import { Show, createSignal, onCleanup, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadBytesResult } from "../../rpc.js"
import type { definition } from "../definition.js"

const CHUNK = 256 * 1024
const MAX_BYTES = 16 * 1024 * 1024

/** Loads a whole file as a blob URL (chunked RPC reads). */
export async function loadBlobUrl(
  rpc: (input: { path: string; offset: number; maxBytes: number }) => Promise<
    { error?: string; size: number; end: number; data: string }
  >,
  path: string,
): Promise<{ url: string; size: number } | { error: string }> {
  const first = await rpc({ path, offset: 0, maxBytes: CHUNK })
  if (first.error) return { error: first.error }
  const chunks: Uint8Array[] = [base64ToBytes(first.data)]
  let loaded = first.end
  while (loaded < first.size && loaded < MAX_BYTES) {
    const next = await rpc({ path, offset: loaded, maxBytes: CHUNK })
    if (next.error) break
    chunks.push(base64ToBytes(next.data))
    loaded = next.end
  }
  const blob = new Blob(chunks as BlobPart[])
  return { url: URL.createObjectURL(blob), size: first.size }
}

export function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Image viewer with fit/100% zoom. */
export function ImageViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [url, setUrl] = createSignal<string | undefined>(undefined)
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [zoom, setZoom] = createSignal<"fit" | "full">("fit")
  let objectUrl: string | undefined

  onMount(async () => {
    const rpc = (input: { path: string; offset: number; maxBytes: number }) =>
      ctx.client.rpc(Explorer).fsReadBytes(input) as Promise<FsReadBytesResult>
    const result = await loadBlobUrl(rpc, props.path)
    if ("error" in result) setError(result.error)
    else {
      objectUrl = result.url
      setUrl(result.url)
    }
  })
  onCleanup(() => {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  })

  return (
    <div class="exp-viewer">
      <div class="exp-viewer-bar">
        <button type="button" onClick={() => setZoom(zoom() === "fit" ? "full" : "fit")}>
          {zoom() === "fit" ? "100%" : ctx.t("viewer.fit")}
        </button>
      </div>
      <Show when={error()}>
        <div class="exp-viewer-status exp-viewer-warn">{error()}</div>
      </Show>
      <Show when={url()}>
        <div class="exp-viewer-image" classList={{ full: zoom() === "full" }}>
          <img src={url()} alt={props.path} />
        </div>
      </Show>
    </div>
  )
}