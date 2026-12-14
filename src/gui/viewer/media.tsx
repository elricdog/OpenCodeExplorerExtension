import { Show, createSignal, onCleanup, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadBytesResult } from "../../rpc.js"
import type { definition } from "../definition.js"
import { loadBlobUrl } from "./image.js"

/** PDF, audio and video viewer: loads the file as a blob and embeds it. */
export function MediaViewer(props: { path: string; kind: "pdf" | "audio" | "video" }) {
  const ctx = usePlugin<typeof definition>()
  const [url, setUrl] = createSignal<string | undefined>(undefined)
  const [error, setError] = createSignal<string | undefined>(undefined)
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

  const name = () => props.path.split(/[\\/]/).pop() ?? props.path

  return (
    <div class="exp-viewer">
      <div class="exp-viewer-bar">
        <span class="exp-viewer-name" title={props.path}>
          {name()}
        </span>
        <Show when={error()}>
          <span class="exp-viewer-warn">{error()}</span>
        </Show>
        <span class="exp-viewer-actions">
          <button type="button" title={ctx.t("menu.shellOpen")} onClick={() => void ctx.client.rpc(Explorer).shellOpen({ path: props.path })}>
            ↗
          </button>
        </span>
      </div>
      <Show when={url()}>
        <div class="exp-viewer-media">
          <Show when={props.kind === "pdf"}>
            <iframe src={url()} title={props.path} class="exp-media-pdf" />
          </Show>
          <Show when={props.kind === "audio"}>
            <audio src={url()} controls class="exp-media-audio" />
          </Show>
          <Show when={props.kind === "video"}>
            <video src={url()} controls class="exp-media-video" />
          </Show>
        </div>
      </Show>
      <Show when={!url() && !error()}>
        <div class="exp-viewer-media">
          <span class="exp-viewer-status">…</span>
        </div>
      </Show>
    </div>
  )
}