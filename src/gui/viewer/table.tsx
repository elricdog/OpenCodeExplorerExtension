import { For, Show, createMemo, createSignal } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { definition } from "../definition.js"

const ROW_CAP = 1000

interface ParsedTable {
  rows: string[][]
  total: number
  columns: number
  truncated: boolean
}

/** Tria el delimiter més freqüent (fora de cometes) de la mostra inicial. */
function detectDelimiter(text: string): string {
  const candidates = [",", ";", "\t", "|"]
  const sample = text.slice(0, 8192)
  let best = ","
  let bestCount = -1
  for (const candidate of candidates) {
    let count = 0
    let inQuotes = false
    for (let index = 0; index < sample.length; index += 1) {
      const character = sample[index]
      if (character === '"') inQuotes = !inQuotes
      else if (!inQuotes && character === candidate) count += 1
    }
    if (count > bestCount) {
      bestCount = count
      best = candidate
    }
  }
  return best
}

/** Analitzador CSV/TSV amb cometes i delimitadors; talla a `maxRows` files. */
function parseDelimited(text: string, delimiter: string, maxRows: number): ParsedTable {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let inQuotes = false
  let total = 0
  let index = 0
  const length = text.length
  let capped = false

  while (index < length) {
    const character = text[index]
    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 2
          continue
        }
        inQuotes = false
        index += 1
        continue
      }
      field += character
      index += 1
      continue
    }
    if (character === '"' && field === "") {
      inQuotes = true
      index += 1
      continue
    }
    if (character === delimiter) {
      row.push(field)
      field = ""
      index += 1
      continue
    }
    if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1
      row.push(field)
      field = ""
      rows.push(row)
      row = []
      total += 1
      index += 1
      if (rows.length >= maxRows) {
        capped = true
        break
      }
      continue
    }
    field += character
    index += 1
  }

  if (field !== "" || row.length > 0) {
    row.push(field)
    rows.push(row)
    total += 1
  }

  if (capped) {
    let remaining = 0
    let previousNewline = false
    for (; index < length; index += 1) {
      const character = text[index]
      if (character === "\n" || character === "\r") {
        if (!previousNewline) remaining += 1
        previousNewline = true
      } else {
        previousNewline = false
      }
    }
    total += remaining
  }

  const columns = rows.reduce((max, item) => Math.max(max, item.length), 0)
  return { rows, total, columns, truncated: capped }
}

export function CsvViewer(props: { text: string; path: string }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const [delimiterChoice, setDelimiterChoice] = createSignal("auto")
  const [headerRow, setHeaderRow] = createSignal(true)

  const parsed = createMemo(() => {
    const delimiter = delimiterChoice() === "auto" ? detectDelimiter(props.text) : delimiterChoice()
    return parseDelimited(props.text, delimiter, ROW_CAP)
  })

  const header = createMemo(() => (headerRow() ? (parsed().rows[0] ?? []) : []))
  const body = createMemo(() => (headerRow() ? parsed().rows.slice(1) : parsed().rows))
  const columns = createMemo(() => Math.max(header().length, parsed().columns))

  const delimiterLabel = (value: string) => (value === "\t" ? "tab" : value)

  const copyCell = (value: string) => {
    void ctx.system.copy(value).then(() => {
      ctx.toast.show({ title: ctx.t("table.copied") })
    })
  }

  return (
    <div class="pt-table">
      <div class="pt-toolbar pt-toolbar-sub">
        <span class="pt-viewer-meta">{ctx.t("table.delimiter")}</span>
        <select
          class="pt-select"
          value={delimiterChoice()}
          onChange={(event) => setDelimiterChoice((event.currentTarget as HTMLSelectElement).value)}
        >
          <option value="auto">{ctx.t("table.auto")}</option>
          <option value=",">,</option>
          <option value=";">;</option>
          <option value="\t">{delimiterLabel("\t")}</option>
          <option value="|">|</option>
        </select>
        <ui.Tooltip value={ctx.t("table.header")}>
          <ui.IconButton
            icon="check"
            label={ctx.t("table.header")}
            pressed={headerRow()}
            onClick={() => setHeaderRow((v) => !v)}
          />
        </ui.Tooltip>
        <span class="pt-gap" />
        <span class="pt-viewer-meta">
          {ctx.t("table.rows", { count: parsed().total })} · {ctx.t("table.columns", { count: columns() })}
        </span>
      </div>
      <Show when={parsed().truncated}>
        <div class="pt-note">{ctx.t("table.truncated", { shown: ROW_CAP, total: parsed().total })}</div>
      </Show>
      <div class="pt-table-scroll">
        <table class="pt-table-grid">
          <Show when={headerRow() && header().length > 0}>
            <thead>
              <tr>
                <For each={Array.from({ length: columns() }, (_, index) => index)}>
                  {(index) => (
                    <th scope="col" onClick={() => copyCell(header()[index] ?? "")}>
                      {header()[index] ?? ""}
                    </th>
                  )}
                </For>
              </tr>
            </thead>
          </Show>
          <tbody>
            <For each={body()}>
              {(row) => (
                <tr>
                  <For each={Array.from({ length: columns() }, (_, index) => index)}>
                    {(index) => (
                      <td onClick={() => copyCell(row[index] ?? "")} title={row[index] ?? ""}>
                        {row[index] ?? ""}
                      </td>
                    )}
                  </For>
                </tr>
              )}
            </For>
          </tbody>
        </table>
        <Show when={parsed().rows.length === 0}>
          <div class="pt-empty">{ctx.t("tree.empty")}</div>
        </Show>
      </div>
    </div>
  )
}
