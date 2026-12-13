import { Show, createMemo } from "solid-js"
import { kindOf } from "./kind.js"
import { TextViewer } from "./text.js"
import { MarkdownViewer } from "./markdown.js"
import { ImageViewer } from "./image.js"
import { CsvViewer } from "./table.js"
import { JsonViewer } from "./json.js"
import { HexViewer } from "./hex.js"
import { MediaViewer } from "./media.js"

/** Renders the viewer that matches the file kind. */
export function ViewerHost(props: { path: string; edit?: boolean }) {
  // Edit mode always uses the text editor, even for Markdown or CSV.
  const kind = createMemo(() => (props.edit === true ? "text" : kindOf(props.path)))
  return (
    <>
      <Show when={kind() === "text"}>
        <TextViewer path={props.path} edit={props.edit === true} />
      </Show>
      <Show when={kind() === "markdown"}>
        <MarkdownViewer path={props.path} />
      </Show>
      <Show when={kind() === "image"}>
        <ImageViewer path={props.path} />
      </Show>
      <Show when={kind() === "csv"}>
        <CsvViewer path={props.path} />
      </Show>
      <Show when={kind() === "json"}>
        <JsonViewer path={props.path} />
      </Show>
      <Show when={kind() === "hex"}>
        <HexViewer path={props.path} edit={props.edit === true} />
      </Show>
      <Show when={kind() === "pdf" || kind() === "audio" || kind() === "video"}>
        <MediaViewer path={props.path} kind={kind() === "pdf" ? "pdf" : kind() === "audio" ? "audio" : "video"} />
      </Show>
    </>
  )
}