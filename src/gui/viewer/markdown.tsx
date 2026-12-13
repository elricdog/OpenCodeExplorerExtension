import { For, Show, createEffect, createSignal, onMount } from "solid-js"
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
  const [toc, setToc] = createSignal<{ level: number; text: string }[]>([])
  let markdownEl: HTMLDivElement | undefined
  let scrollEl: HTMLDivElement | undefined

  const jumpTo = (index: number) => {
    const heading = markdownEl?.querySelectorAll("h1, h2, h3, h4, h5, h6")[index]
    heading?.scrollIntoView({ behavior: "smooth", block: "start" })
  }
  createEffect(() => {
    if (!markdownEl) return
    markdownEl.innerHTML = html()
    // Add a copy button to every rendered code block.
    for (const pre of Array.from(markdownEl.querySelectorAll("pre"))) {
      if (pre.querySelector(".exp-md-copy")) continue
      const button = document.createElement("button")
      button.type = "button"
      button.className = "exp-md-copy"
      button.textContent = "⧉"
      button.title = ctx.t("viewer.copy")
      pre.appendChild(button)
    }
  })

  const onClick = (event: MouseEvent) => {
    const button = (event.target as HTMLElement).closest(".exp-md-copy")
    if (!button) return
    const pre = button.closest("pre")
    const code = pre?.querySelector("code")
    void navigator.clipboard
      .writeText(code?.textContent ?? pre?.textContent ?? "")
      .then(() => ctx.toast.show({ title: ctx.t("edit.copied") }))
      .catch(() => ctx.toast.show({ title: ctx.t("edit.copyFailed"), variant: "error" }))
  }

  onMount(async () => {
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult
      if (result.error || result.encoding === "binary") {
        setHtml("")
        setToc([])
      } else {
        setHtml(DOMPurify.sanitize(marked.parse(result.text, { async: false }) as string))
        const headings: { level: number; text: string }[] = []
        for (const line of result.text.split("\n")) {
          const match = /^(#{1,6})\s+(.+)$/.exec(line)
          if (match) headings.push({ level: match[1].length, text: match[2].replace(/[*_`]/g, "") })
        }
        setToc(headings)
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
      <Show when={toc().length > 1}>
        <div class="exp-md-toc">
          <For each={toc()}>
            {(item, index) => (
              <button
                type="button"
                class="exp-md-toc-item"
                style={{ "margin-left": `${(item.level - 1) * 10}px` }}
                onClick={() => jumpTo(index())}
              >
                {item.text}
              </button>
            )}
          </For>
        </div>
      </Show>
      <div class="exp-viewer-markdown" ref={markdownEl} onClick={onClick} />
    </div>
  )
}