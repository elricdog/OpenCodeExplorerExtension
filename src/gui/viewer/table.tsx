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

/** CSV/TSV viewer: table with a sticky header. */
export function CsvViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [rows, setRows] = createSignal<string[][]>([])
  const [loading, setLoading] = createSignal(true)

  onMount(async () => {
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult
      const text = result.text
      if (result.error || result.encoding === "binary") return
      const delimiter = text.includes("\t") ? "\t" : ","
      const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "")
      setRows(lines.slice(0, MAX_ROWS).map((line) => parseLine(line, delimiter)))
    } finally {
      setLoading(false)
    }
  })

  return (
    <div class="exp-viewer">
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <div class="exp-viewer-table">
        <For each={rows()}>
          {(row, index) => (
            <div class="exp-table-row" classList={{ head: index() === 0 }}>
              <For each={row}>{(cell) => <span class="exp-table-cell">{cell}</span>}</For>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}