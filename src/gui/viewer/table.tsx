import { For, Show, createSignal, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadTextResult } from "../../rpc.js"
import type { definition } from "../definition.js"

const MAX_ROWS = 1000

/** Splits one CSV/TSV line honoring quoted fields. */
export function parseLine(line: string, delimiter: string): string[] {
  const fields: string[] = []
  let current = ""
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"'
          index += 1
        } else quoted = false
      } else current += char
    } else if (char === '"') quoted = true
    else if (char === delimiter) {
      fields.push(current)
      current = ""
    } else current += char
  }
  fields.push(current)
  return fields
}

/** CSV/TSV viewer: table with a sticky header and sortable columns. */
export function CsvViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [rows, setRows] = createSignal<string[][]>([])
  const [loading, setLoading] = createSignal(true)
  const [sort, setSort] = createSignal<{ col: number; dir: 1 | -1 } | undefined>(undefined)

  const toggleSort = (col: number) => {
    setSort((current) =>
      current && current.col === col ? { col, dir: current.dir === 1 ? -1 : 1 } : { col, dir: 1 },
    )
  }

  const body = (): string[][] => {
    const all = rows()
    const state = sort()
    if (!state || all.length < 2) return all
    const [head, ...rest] = all
    const sorted = [...rest].sort((a, b) => {
      const va = a[state.col] ?? ""
      const vb = b[state.col] ?? ""
      const na = Number(va)
      const nb = Number(vb)
      const numeric = va.trim() !== "" && vb.trim() !== "" && Number.isFinite(na) && Number.isFinite(nb)
      return state.dir * (numeric ? na - nb : va.localeCompare(vb))
    })
    return [head, ...sorted]
  }

  onMount(async () => {
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult
      const text = result.text
      if (result.error || result.encoding === "binary") return
      const delimiter = text.includes("\t") ? "\t" : text.includes(";") ? ";" : ","
      const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "")
      setRows(lines.slice(0, MAX_ROWS).map((line) => parseLine(line, delimiter)))
    } finally {
      setLoading(false)
    }
  })

  const name = () => props.path.split(/[\\/]/).pop() ?? props.path

  return (
    <div class="exp-viewer">
      <div class="exp-viewer-bar">
        <span class="exp-viewer-name" title={props.path}>
          {name()}
        </span>
        <Show when={rows().length > 0}>
          <span>
            {rows().length - 1}×{rows()[0].length}
          </span>
        </Show>
        <span class="exp-viewer-actions">
          <button type="button" title={ctx.t("menu.shellOpen")} onClick={() => void ctx.client.rpc(Explorer).shellOpen({ path: props.path })}>
            ↗
          </button>
        </span>
      </div>
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <div class="exp-viewer-table">
        <For each={body()}>
          {(row, index) => (
            <div class="exp-table-row" classList={{ head: index() === 0 }}>
              <For each={row}>
                {(cell, col) =>
                  index() === 0 ? (
                    <span class="exp-table-cell exp-table-head" onClick={() => toggleSort(col())}>
                      {cell} {sort()?.col === col() ? (sort()!.dir === 1 ? "▲" : "▼") : ""}
                    </span>
                  ) : (
                    <span class="exp-table-cell">{cell}</span>
                  )
                }
              </For>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}