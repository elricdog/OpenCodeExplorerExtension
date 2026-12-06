import { Show, createSignal } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { formatBytes } from "../opener.js"
import { definition } from "../definition.js"
import { formatDuration } from "./load.js"

export type MediaKind = "video" | "audio" | "pdf" | "html"

export function MediaViewer(props: {
  url: string
  kind: MediaKind
  name: string
  size: number
  mime: string
}) {
  const ctx = usePlugin<typeof definition>()
  const [info, setInfo] = createSignal("")

  return (
    <div class="pt-media">
      <Show when={props.kind === "video"}>
        <video
          class="pt-media-video"
          controls
          src={props.url}
          onLoadedMetadata={(event) => {
            const element = event.currentTarget
            const dimensions = element.videoWidth > 0 ? ` · ${element.videoWidth}×${element.videoHeight}` : ""
            setInfo(`${formatDuration(element.duration)}${dimensions}`)
          }}
        />
      </Show>
      <Show when={props.kind === "audio"}>
        <div class="pt-media-audio-wrap">
          <audio
            class="pt-media-audio"
            controls
            src={props.url}
            onLoadedMetadata={(event) => setInfo(formatDuration(event.currentTarget.duration))}
          />
        </div>
      </Show>
      <Show when={props.kind === "pdf" || props.kind === "html"}>
        <iframe
          class="pt-media-frame"
          src={props.url}
          title={props.name}
          sandbox={props.kind === "html" ? "" : undefined}
        />
      </Show>
      <div class="pt-viewer-info">
        <span>{props.mime}</span>
        <span class="pt-viewer-dot">·</span>
        <span>{formatBytes(props.size, ctx.locale.locale())}</span>
        <Show when={info()}>
          <span class="pt-viewer-dot">·</span>
          <span>{info()}</span>
        </Show>
        <Show when={props.kind === "pdf"}>
          <span class="pt-viewer-dot">·</span>
          <span class="pt-viewer-meta">{ctx.t("media.pdfNote")}</span>
        </Show>
      </div>
    </div>
  )
}
