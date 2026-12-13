import { Show, createEffect, createSignal, onCleanup } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../rpc.js"
import type { FsEntry, FsReadTextResult } from "../rpc.js"
import type { definition } from "./definition.js"
import { kindOf } from "./viewer/kind.js"
import { loadBlobUrl } from "./viewer/image.js"

const PREVIEW_LINES = 100
const PREVIEW_BYTES = 64 * 1024

/** Formats base64 bytes as a compact hex+ascii head for the quick view. */
export function hexHead(base64: string): string {
  if (!base64) return ""
  const binary = atob(base64)
  const lines: string[] = []
  for (let offset = 0; offset < binary.length; offset += 16) {
    const chunk = binary.slice(offset, offset + 16)
    const hex = Array.from(chunk, (char) => char.charCodeAt(0).toString(16).padStart(2, "0")).join(" ")
    const ascii = Array.from(chunk, (char) => {
      const code = char.charCodeAt(0)
      return code >= 32 && code <= 126 ? char : "."
    }).join("")
    lines.push(`${offset.toString(16).padStart(8, "0")}  ${hex.padEnd(47, " ")} ${ascii}`)
  }
  return lines.join("\n")
}

interface QuickViewState {
  entry: FsEntry | undefined
  text: string
  imageUrl: string | undefined
  error: string | undefined
}

/**
 * Quick view strip (F3): previews the cursor entry — text head, image
 * thumbnail or metadata — without opening a viewer tab.
 */
export function QuickView(props: { entry: () => FsEntry | undefined; open: () => boolean }) {
  const ctx = usePlugin<typeof definition>()
  const [state, setState] = createSignal<QuickViewState>({ entry: undefined, text: "", imageUrl: undefined, error: undefined })
  let objectUrl: string | undefined

  const load = async (entry: FsEntry | undefined) => {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
      objectUrl = undefined
    }
    if (!entry || entry.type !== "file") {
      setState({ entry, text: "", imageUrl: undefined, error: undefined })
      return
    }
    const kind = kindOf(entry.path)
    if (kind === "image") {
      const rpc = (input: { path: string; offset: number; maxBytes: number }) =>
        ctx.client.rpc(Explorer).fsReadBytes(input) as Promise<{ error?: string; size: number; end: number; data: string }>
      const result = await loadBlobUrl(rpc, entry.path)
      if ("error" in result) setState({ entry, text: "", imageUrl: undefined, error: result.error })
      else {
        objectUrl = result.url
        setState({ entry, text: "", imageUrl: result.url, error: undefined })
      }
      return
    }
    // Binary files get a hex head instead of an error.
    if (kindOf(entry.path) === "hex") {
      try {
        const bytes = (await ctx.client.rpc(Explorer).fsReadBytes({
          path: entry.path,
          offset: 0,
          maxBytes: 2048,
        })) as { error?: string; data: string }
        if (bytes.error) {
          setState({ entry, text: "", imageUrl: undefined, error: bytes.error })
          return
        }
        setState({ entry, text: hexHead(bytes.data), imageUrl: undefined, error: undefined })
        return
      } catch {
        // fall through to the error state below
      }
    }
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadText({
        path: entry.path,
        maxBytes: PREVIEW_BYTES,
      })) as FsReadTextResult
      if (result.error || result.encoding === "binary") {
        setState({ entry, text: hexHead(""), imageUrl: undefined, error: result.error ?? ctx.t("viewer.binary") })
        return
      }
      const lines = result.text.split("\n").slice(0, PREVIEW_LINES).join("\n")
      setState({ entry, text: lines, imageUrl: undefined, error: undefined })
    } catch (error) {
      setState({ entry, text: "", imageUrl: undefined, error: error instanceof Error ? error.message : String(error) })
    }
  }

  // Reload whenever the cursor entry changes while the strip is open.
  createEffect(() => {
    if (!props.open()) return
    void load(props.entry())
  })
  onCleanup(() => {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  })

  return (
    <Show when={props.open()}>
      <div class="exp-quickview">
        <div class="exp-quickview-title">
          {state().entry?.name ?? ""}
          <Show when={state().error}>
            <span class="exp-viewer-warn"> {state().error}</span>
          </Show>
        </div>
        <Show when={state().imageUrl}>
          <img class="exp-quickview-image" src={state().imageUrl} alt="" />
        </Show>
        <Show when={!state().imageUrl && state().text}>
          <pre class="exp-quickview-text">{state().text}</pre>
        </Show>
      </div>
    </Show>
  )
}