import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { marked } from "marked"
import DOMPurify from "dompurify"
import { usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { dirnameOf, openInViewer, resolveAgainst } from "../opener.js"
import { definition } from "../definition.js"
import { kindOf, mimeOf } from "./kind.js"
import { base64ToBytes, toolsRpc } from "./load.js"
import { languageOf, tokenize, tokensToHtml } from "./highlight.js"
import { CodeViewer } from "./code.js"

const MAX_MD_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_MD_IMAGES = 24

const IMAGE_PATTERN = /!\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)|<img[^>]+src=["']([^"']+)["']/g

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "seccio"
}

export function MarkdownViewer(props: { text: string; path: string; session: MountedSession }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const rpc = toolsRpc(ctx.client)
  let containerRef: HTMLDivElement | undefined

  const [mode, setMode] = createSignal<"rendered" | "source">("rendered")
  const [fontSize, setFontSize] = createSignal(14)
  const [toc, setToc] = createSignal<Array<{ level: number; text: string; id: string }>>([])
  const [tocOpen, setTocOpen] = createSignal(false)
  const [renderError, setRenderError] = createSignal<string | undefined>()

  const blobUrls: string[] = []
  onCleanup(() => {
    for (const url of blobUrls) URL.revokeObjectURL(url)
  })

  /** Substitueix les imatges relatives del Markdown per blob URL carregades del disc. */
  const resolveImages = async (text: string): Promise<string> => {
    const dir = dirnameOf(props.path)
    const replacements = new Map<string, string>()
    const pattern = new RegExp(IMAGE_PATTERN.source, "g")
    let match: RegExpExecArray | null
    let count = 0
    while ((match = pattern.exec(text)) !== null && count < MAX_MD_IMAGES) {
      const source = match[1] ?? match[2]
      if (!source || /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|#|data:|blob:)/.test(source)) continue
      count += 1
      const target = resolveAgainst(dir, source)
      if (!target) continue
      try {
        const result = await rpc.fsReadBytes({ path: target, maxBytes: MAX_MD_IMAGE_BYTES })
        if (result.error) continue
        const bytes = base64ToBytes(result.data)
        const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: mimeOf(target, kindOf(target)) }))
        blobUrls.push(url)
        replacements.set(source, url)
      } catch {
        // Imatge no disponible: es queda la ruta original.
      }
    }
    if (replacements.size === 0) return text
    return text.replace(new RegExp(IMAGE_PATTERN.source, "g"), (full, group1?: string, group2?: string) => {
      const source = group1 ?? group2
      const replacement = source ? replacements.get(source) : undefined
      return source && replacement ? full.replace(source, replacement) : full
    })
  }

  const postProcess = (container: HTMLDivElement) => {
    const headings = container.querySelectorAll("h1, h2, h3, h4, h5, h6")
    const entries: Array<{ level: number; text: string; id: string }> = []
    headings.forEach((heading, index) => {
      const label = heading.textContent ?? ""
      const id = `pt-md-${slugify(label)}-${index}`
      heading.id = id
      entries.push({ level: Number(heading.tagName[1]), text: label, id })
    })
    setToc(entries)

    container.querySelectorAll("pre > code").forEach((block) => {
      const classAttribute = block.getAttribute("class") ?? ""
      const languageMatch = /language-([\w+-]+)/.exec(classAttribute)
      const language = languageOf(`f.${languageMatch?.[1] ?? ""}`)
      const code = block.textContent ?? ""
      block.innerHTML = tokensToHtml(code, tokenize(code, language))
    })
  }

  let generation = 0
  createEffect(() => {
    const text = props.text
    const path = props.path
    if (mode() !== "rendered") return
    const current = ++generation
    void (async () => {
      try {
        setRenderError(undefined)
        const resolved = await resolveImages(text)
        if (current !== generation) return
        const html = marked.parse(resolved, { gfm: true, breaks: false, async: false }) as string
        const clean = DOMPurify.sanitize(html)
        if (current !== generation) return
        const container = containerRef
        if (!container) return
        container.innerHTML = clean
        postProcess(container)
      } catch (error) {
        if (current === generation) setRenderError(error instanceof Error ? error.message : String(error))
      }
    })()
  })

  const scrollToId = (id: string) => {
    const element = containerRef?.querySelector(`#${CSS.escape(id)}`)
    element?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  const onContainerClick = (event: MouseEvent) => {
    const anchor = (event.target as HTMLElement).closest("a")
    if (!anchor) return
    const href = anchor.getAttribute("href") ?? ""
    if (!href) return
    event.preventDefault()
    if (href.startsWith("#")) {
      try {
        scrollToId(decodeURIComponent(href.slice(1)))
      } catch {
        // Àncora no vàlida: ignora.
      }
      return
    }
    if (/^(?:https?:|mailto:)/i.test(href)) {
      ctx.system.openExternal(href)
      return
    }
    const target = resolveAgainst(dirnameOf(props.path), href.split("#")[0])
    if (target) openInViewer(ctx, target, props.session)
  }

  return (
    <div class="pt-markdown">
      <div class="pt-toolbar pt-toolbar-sub">
        <ui.Tooltip value={ctx.t("md.rendered")}>
          <ui.IconButton icon="eye" label={ctx.t("md.rendered")} pressed={mode() === "rendered"} onClick={() => setMode("rendered")} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("md.source")}>
          <ui.IconButton icon="code" label={ctx.t("md.source")} pressed={mode() === "source"} onClick={() => setMode("source")} />
        </ui.Tooltip>
        <span class="pt-gap" />
        <ui.Tooltip value={ctx.t("md.fontDown")}>
          <ui.IconButton icon="minus" label={ctx.t("md.fontDown")} onClick={() => setFontSize((v) => Math.max(10, v - 1))} />
        </ui.Tooltip>
        <span class="pt-viewer-meta">{fontSize()}px</span>
        <ui.Tooltip value={ctx.t("md.fontUp")}>
          <ui.IconButton icon="plus" label={ctx.t("md.fontUp")} onClick={() => setFontSize((v) => Math.min(28, v + 1))} />
        </ui.Tooltip>
        <span class="pt-gap" />
        <Show when={mode() === "rendered" && toc().length > 0}>
          <ui.Tooltip value={ctx.t("md.toc")}>
            <ui.IconButton
              icon="bullet-list"
              label={ctx.t("md.toc")}
              pressed={tocOpen()}
              onClick={() => setTocOpen((v) => !v)}
            />
          </ui.Tooltip>
        </Show>
      </div>
      <Show when={renderError()}>
        <div class="pt-viewer-error">
          <span>{ctx.t("md.renderError")}: {renderError()}</span>
          <ui.Button size="small" onClick={() => setMode("source")}>{ctx.t("md.source")}</ui.Button>
        </div>
      </Show>
      <div class="pt-markdown-stage">
        <Show when={mode() === "rendered" && !renderError()}>
          <div class="pt-md-scroll" onClick={onContainerClick}>
            <div class="pt-md" ref={containerRef} style={{ "font-size": `${fontSize()}px` }} />
            <Show when={tocOpen() && toc().length > 0}>
              <div class="pt-md-toc">
                <For each={toc()}>
                  {(entry) => (
                    <button
                      class="pt-md-toc-item"
                      style={{ "padding-left": `${8 + (entry.level - 1) * 10}px` }}
                      onClick={() => {
                        scrollToId(entry.id)
                        setTocOpen(false)
                      }}
                    >
                      {entry.text}
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>
        </Show>
        <Show when={mode() === "source" || renderError()}>
          <CodeViewer
            text={props.text}
            path={props.path}
            language="markdown"
            encoding="utf-8"
            size={props.text.length}
            truncated={false}
            session={props.session}
          />
        </Show>
      </div>
    </div>
  )
}
