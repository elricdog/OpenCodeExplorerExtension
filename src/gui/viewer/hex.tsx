import { For, Show, createSignal, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadBytesResult } from "../../rpc.js"
import type { definition } from "../definition.js"
import { base64ToBytes } from "./image.js"

const MAX_BYTES = 64 * 1024

interface HexRow {
  offset: string
  hex: string
  ascii: string
}

/** Binary viewer: hex dump with an ASCII pane. */
export function HexViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [rows, setRows] = createSignal<HexRow[]>([])
  const [size, setSize] = createSignal(0)
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [loading, setLoading] = createSignal(true)

  onMount(async () => {
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadBytes({
        path: props.path,
        offset: 0,
        maxBytes: MAX_BYTES,
      })) as FsReadBytesResult
      if (result.error) {
        setError(result.error)
        return
      }
      setSize(result.size)
      const bytes = base64ToBytes(result.data)
      const dump: HexRow[] = []
      for (let offset = 0; offset < bytes.length; offset += 16) {
        const slice = bytes.subarray(offset, Math.min(offset + 16, bytes.length))
        const hex = Array.from(slice)
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join(" ")
          .padEnd(47, " ")
        const ascii = Array.from(slice)
          .map((byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : "."))
          .join("")
        dump.push({ offset: offset.toString(16).padStart(8, "0"), hex, ascii })
      }
      setRows(dump)
    } finally {
      setLoading(false)
    }
  })

  return (
    <div class="exp-viewer">
      <div class="exp-viewer-bar">
        <span>{size()} B</span>
      </div>
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <Show when={error()}>
        <div class="exp-viewer-status exp-viewer-warn">{error()}</div>
      </Show>
      <div class="exp-viewer-hex">
        <For each={rows()}>
          {(row) => (
            <div class="exp-hex-row">
              <span class="exp-hex-offset">{row.offset}</span>
              <span class="exp-hex-bytes">{row.hex}</span>
              <span class="exp-hex-ascii">{row.ascii}</span>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}