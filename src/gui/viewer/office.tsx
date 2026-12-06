import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { unzipSync, strFromU8 } from "fflate"
import { usePlugin } from "@opencode/plugin/gui"
import { basenameOf } from "../opener.js"
import { definition } from "../definition.js"

const MAX_DOC_PARAGRAPHS = 2000
const MAX_SLIDES = 200
const MAX_SHEETS = 20
const MAX_SHEET_ROWS = 500
const MAX_SHEET_COLS = 60

type OfficeDoc =
  | { type: "docx"; paragraphs: string[] }
  | { type: "pptx"; slides: Array<{ number: number; paragraphs: string[] }> }
  | { type: "xlsx"; sheets: Array<{ name: string; rows: string[][]; truncated: boolean }> }

type OfficeState = { status: "loading" } | { status: "error" } | { status: "ready"; doc: OfficeDoc }

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
}

/** Extreu les executes de text dels grups capturets d'un patró (marca "g"). */
function textRuns(xml: string, pattern: RegExp): string[] {
  const regex = new RegExp(pattern.source, "g")
  const runs: string[] = []
  let match: RegExpExecArray | null
  while ((match = regex.exec(xml)) !== null) runs.push(match[1])
  return runs.map(decodeEntities)
}

function docxParagraphs(entries: Record<string, Uint8Array>): string[] {
  const file = entries["word/document.xml"]
  if (!file) return []
  const xml = strFromU8(file)
  const paragraphs: string[] = []
  for (const chunk of xml.split("</w:p>")) {
    if (paragraphs.length >= MAX_DOC_PARAGRAPHS) break
    const text = textRuns(chunk, /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/).join("").trim()
    if (text) paragraphs.push(text)
  }
  return paragraphs
}

function pptxSlides(entries: Record<string, Uint8Array>): Array<{ number: number; paragraphs: string[] }> {
  const slides: Array<{ number: number; paragraphs: string[] }> = []
  const names = Object.keys(entries)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .map((name) => ({ name, number: Number(/slide(\d+)\.xml/.exec(name)?.[1] ?? 0) }))
    .sort((a, b) => a.number - b.number)
    .slice(0, MAX_SLIDES)
  for (const slide of names) {
    const xml = strFromU8(entries[slide.name])
    const paragraphs: string[] = []
    for (const chunk of xml.split("</a:p>")) {
      const text = textRuns(chunk, /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/).join("").trim()
      if (text) paragraphs.push(text)
    }
    slides.push({ number: slide.number, paragraphs })
  }
  return slides
}

function columnToIndex(letters: string): number {
  let index = 0
  for (let i = 0; i < letters.length; i++) {
    const code = letters.charCodeAt(i)
    if (code < 65 || code > 90) return -1
    index = index * 26 + (code - 64)
  }
  return index - 1
}

function xlsxSheets(entries: Record<string, Uint8Array>): Array<{ name: string; rows: string[][]; truncated: boolean }> {
  const shared: string[] = []
  const sharedFile = entries["xl/sharedStrings.xml"]
  if (sharedFile) {
    for (const item of strFromU8(sharedFile).split("</si>")) {
      shared.push(textRuns(item, /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/).join(""))
    }
  }

  const workbookFile = entries["xl/workbook.xml"]
  if (!workbookFile) return []
  const defs: Array<{ name: string; rid: string }> = []
  for (const tag of strFromU8(workbookFile).match(/<sheet\s[^>]*\/?>/g) ?? []) {
    const name = /name="([^"]*)"/.exec(tag)?.[1]
    const rid = /r:id="([^"]*)"/.exec(tag)?.[1]
    if (name && rid) defs.push({ name: decodeEntities(name), rid })
  }

  const targets = new Map<string, string>()
  const relsFile = entries["xl/_rels/workbook.xml.rels"]
  if (relsFile) {
    for (const tag of strFromU8(relsFile).match(/<Relationship\s[^>]*\/?>/g) ?? []) {
      const id = /Id="([^"]*)"/.exec(tag)?.[1]
      const target = /Target="([^"]*)"/.exec(tag)?.[1]
      if (!id || !target) continue
      let path = decodeEntities(target)
      if (path.startsWith("/")) path = path.slice(1)
      else if (!path.startsWith("xl/")) path = `xl/${path}`
      targets.set(id, path)
    }
  }

  const sheets: Array<{ name: string; rows: string[][]; truncated: boolean }> = []
  for (const def of defs.slice(0, MAX_SHEETS)) {
    const target = targets.get(def.rid)
    const rawRows: Map<number, string>[] = []
    let truncated = false
    if (target && entries[target]) {
      const xml = strFromU8(entries[target])
      for (const chunk of xml.split("</row>")) {
        if (!/<row[^>]*>/.test(chunk)) continue
        if (rawRows.length >= MAX_SHEET_ROWS) {
          truncated = true
          break
        }
        const cells = new Map<number, string>()
        const cellPattern = /<c\s[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g
        let cellMatch: RegExpExecArray | null
        while ((cellMatch = cellPattern.exec(chunk)) !== null) {
          const tag = cellMatch[0]
          const ref = /r="([A-Z]+)\d+"/.exec(tag)?.[1]
          if (!ref) continue
          const column = columnToIndex(ref)
          if (column < 0 || column >= MAX_SHEET_COLS) continue
          const type = /t="([^"]*)"/.exec(tag)?.[1] ?? "n"
          let text = ""
          if (type === "inlineStr") {
            text = textRuns(tag, /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/).join("")
          } else {
            const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(tag)?.[1] ?? ""
            if (type === "s") text = shared[Number(raw)] ?? ""
            else if (type === "b") text = raw === "1" ? "TRUE" : "FALSE"
            else text = decodeEntities(raw)
          }
          cells.set(column, text)
        }
        rawRows.push(cells)
      }
    }
    let width = 0
    for (const cells of rawRows) {
      for (const column of cells.keys()) {
        if (column + 1 > width) width = column + 1
      }
    }
    const rows = rawRows.map((cells) => {
      const row: string[] = []
      for (let i = 0; i < width; i++) row.push(cells.get(i) ?? "")
      return row
    })
    sheets.push({ name: def.name, rows, truncated })
  }
  return sheets
}

/** Visualitzador Office (docx/pptx/xlsx): previsualització de text i taules sense format. */
export function OfficeViewer(props: { url: string; name: string }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const [state, setState] = createSignal<OfficeState>({ status: "loading" })
  const [sheetIndex, setSheetIndex] = createSignal(0)

  const baseName = basenameOf(props.name)
  const extension = baseName.includes(".") ? baseName.split(".").pop()!.toLowerCase() : ""

  const ready = () => {
    const current = state()
    return current.status === "ready" ? current : undefined
  }

  let generation = 0
  onCleanup(() => {
    generation += 1
  })

  createEffect(() => {
    const url = props.url
    const current = ++generation
    setState({ status: "loading" })
    setSheetIndex(0)
    void (async () => {
      try {
        const response = await fetch(url)
        const buffer = new Uint8Array(await response.arrayBuffer())
        if (current !== generation) return
        const entries = unzipSync(buffer)
        if (current !== generation) return
        let doc: OfficeDoc
        if (extension === "docx" || extension === "docm") doc = { type: "docx", paragraphs: docxParagraphs(entries) }
        else if (extension === "pptx" || extension === "pptm") doc = { type: "pptx", slides: pptxSlides(entries) }
        else doc = { type: "xlsx", sheets: xlsxSheets(entries) }
        setState({ status: "ready", doc })
      } catch {
        if (current !== generation) return
        setState({ status: "error" })
      }
    })()
  })

  return (
    <div class="pt-office">
      <div class="pt-office-note">{ctx.t("office.note")}</div>
      <Show when={state().status === "loading"}>
        <div class="pt-loading">
          <ui.Loader size="large" />
        </div>
      </Show>
      <Show when={state().status === "error"}>
        <div class="pt-viewer-error">
          <span>{ctx.t("office.parseFailed")}</span>
        </div>
      </Show>
      <Show when={ready()} keyed>
        {(current) => {
          const doc = current.doc
          if (doc.type === "docx") {
            return (
              <div class="pt-office-scroll">
                <Show
                  when={doc.paragraphs.length > 0}
                  fallback={<div class="pt-empty">{ctx.t("office.noText")}</div>}
                >
                  <div class="pt-office-doc">
                    <For each={doc.paragraphs}>{(paragraph) => <p>{paragraph}</p>}</For>
                  </div>
                </Show>
              </div>
            )
          }
          if (doc.type === "pptx") {
            return (
              <div class="pt-office-scroll">
                <Show when={doc.slides.length > 0} fallback={<div class="pt-empty">{ctx.t("office.noText")}</div>}>
                  <For each={doc.slides}>
                    {(slide) => (
                      <div class="pt-office-slide">
                        <h4>{ctx.t("office.slide", { n: slide.number })}</h4>
                        <For each={slide.paragraphs}>{(paragraph) => <p>{paragraph}</p>}</For>
                      </div>
                    )}
                  </For>
                </Show>
              </div>
            )
          }
          const sheets = doc.sheets
          return (
            <Show when={sheets.length > 0} fallback={<div class="pt-empty">{ctx.t("office.noText")}</div>}>
              <div class="pt-office-toolbar">
                <span class="pt-viewer-meta">{ctx.t("office.sheet")}</span>
                <select
                  class="pt-select"
                  value={String(sheetIndex())}
                  onChange={(event) => setSheetIndex(Number((event.currentTarget as HTMLSelectElement).value))}
                >
                  <For each={sheets}>
                    {(sheet, index) => <option value={String(index())}>{sheet.name}</option>}
                  </For>
                </select>
              </div>
              <div class="pt-table-scroll">
                <table class="pt-table-grid">
                  <tbody>
                    <For each={sheets[Math.min(sheetIndex(), sheets.length - 1)]?.rows ?? []}>
                      {(row) => (
                        <tr>
                          <For each={row}>{(cell) => <td title={cell}>{cell}</td>}</For>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
              <Show when={sheets[Math.min(sheetIndex(), sheets.length - 1)]?.truncated}>
                <div class="pt-note">{ctx.t("office.rowsTruncated", { count: MAX_SHEET_ROWS })}</div>
              </Show>
            </Show>
          )
        }}
      </Show>
    </div>
  )
}
