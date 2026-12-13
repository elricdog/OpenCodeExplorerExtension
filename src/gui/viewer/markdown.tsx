import { Show, createEffect, createSignal, onMount } from "solid-js"
import { marked } from "marked"
import DOMPurify from "dompurify"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadTextResult } from "../../rpc.js"
import type { definition } from "../definition.js"

/** Markdown viewer: rendered GFM with sanitizing. */
export function MarkdownViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [html, setHtml] = createSignal("")
  const [loading, setLoading] = createSignal(true)
  let markdownEl: HTMLDivElement | undefined
  createEffect(() => {
    if (markdownEl) markdownEl.innerHTML = html()
  })

  onMount(async () => {
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult
      if (result.error || result.encoding === "binary") {
        setHtml("")
      } else {
        setHtml(DOMPurify.sanitize(marked.parse(result.text, { async: false }) as string))
      }
    } finally {
      setLoading(false)
    }
  })

  return (
    <div class="exp-viewer">
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <div class="exp-viewer-markdown" ref={markdownEl} />
    </div>
  )
}