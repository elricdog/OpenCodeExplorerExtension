import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { definition } from "../definition.js"
import { dirnameOf, openInViewer, toSlash } from "../opener.js"
import { mergeLineSegments, tokenize, type ImportLink } from "./highlight.js"
import { extractOutline } from "./outline.js"
import { toolsRpc } from "./load.js"

const LINE_CAP_STEP = 3000
const MATCH_LIMIT = 5000

interface CodeMatch {
  start: number
  end: number
  line: number
}

/** Extensions provades en resoldre imports relatius (per ordre de probabilitat). */
const IMPORT_EXTENSIONS = [
  "",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".py",
  ".go",
  ".rs",
  ".vue",
  ".svelte",
  ".css",
  ".scss",
  ".md",
]

/** Cadena entre cometes que és un import relative (./ ../). */
const IMPORT_SPEC_RE = /^(["'])(\.{1,2}\/[^"'\n]*)\1$/

export function CodeViewer(props: {
  text: string
  path: string
  language: string
  encoding: string
  size: number
  truncated: boolean
  session: MountedSession
  focusTarget?: { line: number; nonce: number }
}) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const rpc = toolsRpc(ctx.client)
  const prefs = () => ctx.stores.prefs.value

  let scrollRef: HTMLDivElement | undefined
  let findInputRef: HTMLInputElement | undefined
  let lineInputRef: HTMLInputElement | undefined
  let activeElement: HTMLElement | undefined

  const [lineCap, setLineCap] = createSignal(LINE_CAP_STEP)
  const [lineOpen, setLineOpen] = createSignal(false)
  const [lineDraft, setLineDraft] = createSignal("")
  const [findOpen, setFindOpen] = createSignal(false)
  const [findQuery, setFindQuery] = createSignal("")
  const [caseSensitive, setCaseSensitive] = createSignal(false)
  const [useRegex, setUseRegex] = createSignal(false)
  const [findIndex, setFindIndex] = createSignal(0)

  const fontSize = () => prefs().viewerFontSize
  const wrap = () => prefs().viewerWrap

  const lines = createMemo(() => props.text.split("\n"))

  const lineOffsets = createMemo(() => {
    const offsets: number[] = [0]
    const source = lines()
    for (let index = 0; index < source.length; index += 1) {
      offsets.push(offsets[index] + source[index].length + 1)
    }
    return offsets
  })

  const tokens = createMemo(() => tokenize(props.text, props.language))

  const [outlineOpen, setOutlineOpen] = createSignal(false)
  const outline = createMemo(() => extractOutline(props.text, props.language))

  // Imports relatius clicables: tokens de cadena amb especificador ./ o ../.
  const importLinks = createMemo<ImportLink[]>(() => {
    const result: ImportLink[] = []
    for (const token of tokens()) {
      if (token.cls !== "string" || token.end - token.start < 3) continue
      const raw = props.text.slice(token.start, token.end)
      const match = IMPORT_SPEC_RE.exec(raw)
      if (!match) continue
      result.push({ start: token.start + 1, end: token.end - 1, spec: match[2] })
    }
    return result
  })

  const resolveCache = new Map<string, string | undefined>()

  /** Resol un especificador d'import relatiu contra el directori del fitxer. */
  const resolveImport = async (spec: string): Promise<string | undefined> => {
    const cached = resolveCache.get(spec)
    if (cached !== undefined) return cached
    const normalizedBase = toSlash(dirnameOf(props.path))
    const absolute = normalizedBase.startsWith("/")
    const segments = normalizedBase.split("/").filter((part) => part !== "")
    for (const part of spec.split("/")) {
      if (part === "" || part === ".") continue
      if (part === "..") segments.pop()
      else segments.push(part)
    }
    const base = (absolute ? "/" : "") + segments.join("/")
    const candidates: string[] = []
    for (const extension of IMPORT_EXTENSIONS) candidates.push(base + extension)
    for (const extension of IMPORT_EXTENSIONS) {
      if (extension !== "") candidates.push(`${base}/index${extension}`)
    }
    const results = await Promise.all(
      candidates.map(async (candidate): Promise<string | undefined> => {
        try {
          const stats = await rpc.fsStat({ path: candidate })
          return stats.isFile && !stats.error ? candidate : undefined
        } catch {
          return undefined
        }
      }),
    )
    const found = results.find((item) => item !== undefined)
    resolveCache.set(spec, found)
    return found
  }

  const openImport = async (spec: string) => {
    const resolved = await resolveImport(spec)
    if (!resolved) {
      ctx.toast.show({ title: ctx.t("code.importNotFound"), description: spec })
      return
    }
    openInViewer(ctx, resolved, props.session)
  }

  // Tanca el desplegable de l'esquema en clics exteriors.
  onMount(() => {
    const onDocumentClick = (event: Event) => {
      const target = event.target as HTMLElement | null
      if (target && typeof target.closest === "function" && target.closest(".pt-outline-wrap")) return
      setOutlineOpen(false)
    }
    document.addEventListener("click", onDocumentClick)
    onCleanup(() => document.removeEventListener("click", onDocumentClick))
  })

  const matches = createMemo<CodeMatch[]>(() => {
    const query = findQuery()
    if (!findOpen() || query === "") return []
    const result: CodeMatch[] = []
    const source = lines()
    let regex: RegExp | undefined
    if (useRegex()) {
      try {
        regex = new RegExp(query, caseSensitive() ? "y" : "iy")
      } catch {
        return []
      }
    }
    let offset = 0
    for (let line = 0; line < source.length && result.length < MATCH_LIMIT; line += 1) {
      const text = source[line]
      if (regex) {
        regex.lastIndex = 0
        let match: RegExpExecArray | null
        while (result.length < MATCH_LIMIT && (match = regex.exec(text)) !== null) {
          if (match[0].length === 0) {
            regex.lastIndex += 1
            if (regex.lastIndex > text.length) break
            continue
          }
          result.push({ start: offset + match.index, end: offset + match.index + match[0].length, line })
        }
      } else {
        const needle = caseSensitive() ? query : query.toLowerCase()
        const haystack = caseSensitive() ? text : text.toLowerCase()
        let index = haystack.indexOf(needle)
        while (index !== -1 && result.length < MATCH_LIMIT) {
          result.push({ start: offset + index, end: offset + index + needle.length, line })
          index = haystack.indexOf(needle, index + Math.max(1, needle.length))
        }
      }
      offset += text.length + 1
    }
    return result
  })

  const matchesByLine = createMemo(() => {
    const map = new Map<number, Array<{ start: number; end: number; index: number }>>()
    matches().forEach((match, index) => {
      const list = map.get(match.line) ?? []
      list.push({ start: match.start, end: match.end, index })
      map.set(match.line, list)
    })
    return map
  })

  const currentMatch = createMemo(() => {
    const list = matches()
    if (list.length === 0) return undefined
    return list[Math.min(findIndex(), list.length - 1)]
  })

  const findCount = createMemo(() => {
    const list = matches()
    if (list.length === 0) return ctx.t("code.noMatches")
    return `${Math.min(findIndex() + 1, list.length)}/${list.length}`
  })

  // Desplaça la coincidència actual al centre.
  createEffect(() => {
    const match = currentMatch()
    if (!match || !findOpen()) return
    scrollRef?.querySelector(`[data-line="${match.line}"]`)?.scrollIntoView({ block: "center", inline: "nearest" })
  })

  // Reinicia la índex en canviar la consulta.
  createEffect(() => {
    findQuery()
    setFindIndex(0)
  })

  // En obrir la cerca, foc a l'entrada.
  createEffect(() => {
    if (findOpen()) queueMicrotask(() => findInputRef?.select())
  })

  // En obrir l'entrada de línia, foc al camp.
  createEffect(() => {
    if (lineOpen()) queueMicrotask(() => lineInputRef?.select())
  })

  /** Scrolls to a 1-based line, flashes it and marks it active. */
  const scrollToLine = (line: number) => {
    const total = lines().length
    if (line < 1 || line > total) return
    if (line > lineCap()) setLineCap(Math.ceil(line / LINE_CAP_STEP) * LINE_CAP_STEP)
    queueMicrotask(() => {
      const element = scrollRef?.querySelector(`[data-line="${line - 1}"]`) as HTMLElement | undefined
      if (!element) return
      element.scrollIntoView({ block: "center", inline: "nearest" })
      element.classList.add("pt-code-flash")
      setTimeout(() => element.classList.remove("pt-code-flash"), 1600)
      activeElement?.classList.remove("pt-code-active")
      element.classList.add("pt-code-active")
      activeElement = element
    })
  }

  // Focus demanat des del visualitzador (esdeveniments open_file, cerca…).
  createEffect(() => {
    const target = props.focusTarget
    if (!target) return
    scrollToLine(target.line)
  })

  const gotoLine = () => {
    const parsed = Number.parseInt(lineDraft(), 10)
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > lines().length) {
      ctx.toast.show({ title: ctx.t("goto.invalid"), variant: "error" })
      return
    }
    scrollToLine(parsed)
    setLineOpen(false)
  }

  const onLineKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault()
      gotoLine()
    } else if (event.key === "Escape") {
      setLineOpen(false)
    }
  }

  const visibleCount = createMemo(() => Math.min(lines().length, lineCap()))
  const lineIndexes = createMemo(() => Array.from({ length: visibleCount() }, (_, index) => index))

  const segmentsFor = (lineIndex: number) => {
    const start = lineOffsets()[lineIndex]
    const end = start + lines()[lineIndex].length
    return mergeLineSegments(props.text, start, end, tokens(), matchesByLine().get(lineIndex), importLinks())
  }

  const onLineClick = (event: MouseEvent) => {
    activeElement?.classList.remove("pt-code-active")
    const element = event.currentTarget as HTMLElement
    element.classList.add("pt-code-active")
    activeElement = element
  }

  const moveMatch = (delta: number) => {
    const list = matches()
    if (list.length === 0) return
    setFindIndex((index) => (index + delta + list.length) % list.length)
  }

  const onFindKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault()
      moveMatch(event.shiftKey ? -1 : 1)
    } else if (event.key === "Escape") {
      setFindOpen(false)
    }
  }

  const onScrollKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault()
      setFindOpen(true)
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g") {
      event.preventDefault()
      setLineOpen(true)
    } else if (event.key === "Escape" && findOpen()) {
      setFindOpen(false)
    } else if (event.key === "Escape" && lineOpen()) {
      setLineOpen(false)
    }
  }

  const changeFontSize = (delta: number) => {
    ctx.stores.prefs.update((draft) => {
      draft.viewerFontSize = Math.min(24, Math.max(9, draft.viewerFontSize + delta))
    })
  }

  const copyAll = () => {
    void ctx.system.copy(props.text).then(() => {
      ctx.toast.show({ title: ctx.t("code.copied") })
    })
  }

  return (
    <div class="pt-code" classList={{ "pt-code-wrap": wrap() }}>
      <div class="pt-toolbar pt-toolbar-sub">
        <ui.Tooltip value={ctx.t("goto.line")}>
          <ui.IconButton
            icon="enter"
            label={ctx.t("goto.line")}
            pressed={lineOpen()}
            onClick={() => setLineOpen((value) => !value)}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("code.find")}>
          <ui.IconButton
            icon="magnifying-glass"
            label={ctx.t("code.find")}
            pressed={findOpen()}
            onClick={() => setFindOpen((v) => !v)}
          />
        </ui.Tooltip>
        <div class="pt-fav-wrap pt-switcher-wrap pt-outline-wrap">
          <ui.Tooltip value={ctx.t("code.outline")}>
            <ui.IconButton
              icon="file-tree"
              label={ctx.t("code.outline")}
              pressed={outlineOpen()}
              onClick={() => setOutlineOpen((value) => !value)}
            />
          </ui.Tooltip>
          <Show when={outlineOpen()}>
            <div class="pt-fav-menu pt-switcher-menu pt-outline-menu">
              <Show when={outline().length === 0}>
                <div class="pt-history-status">{ctx.t("code.outlineEmpty")}</div>
              </Show>
              <For each={outline()}>
                {(symbol) => (
                  <button
                    class="pt-menu-item"
                    title={`${symbol.name} · ${symbol.line + 1}`}
                    onClick={() => {
                      setOutlineOpen(false)
                      scrollToLine(symbol.line + 1)
                    }}
                  >
                    <ui.Icon
                      name={
                        symbol.kind === "function"
                          ? "code"
                          : symbol.kind === "class"
                            ? "cube"
                            : symbol.kind === "type"
                              ? "outline-code-brackets"
                              : "bullet-list"
                      }
                      size="small"
                    />
                    <span class="pt-fav-name">{symbol.name}</span>
                    <span class="pt-history-date">{symbol.line + 1}</span>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
        <ui.Tooltip value={ctx.t("code.wrap")}>
          <ui.IconButton icon="text-wrap" label={ctx.t("code.wrap")} pressed={wrap()} onClick={() => ctx.stores.prefs.update((draft) => { draft.viewerWrap = !draft.viewerWrap })} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("code.fontSizeDown")}>
          <ui.IconButton icon="minus" label={ctx.t("code.fontSizeDown")} onClick={() => changeFontSize(-1)} />
        </ui.Tooltip>
        <span class="pt-viewer-meta">{fontSize()}px</span>
        <ui.Tooltip value={ctx.t("code.fontSizeUp")}>
          <ui.IconButton icon="plus" label={ctx.t("code.fontSizeUp")} onClick={() => changeFontSize(1)} />
        </ui.Tooltip>
        <span class="pt-gap" />
        <ui.Tooltip value={ctx.t("code.copy")}>
          <ui.IconButton icon="copy" label={ctx.t("code.copy")} onClick={copyAll} />
        </ui.Tooltip>
      </div>
      <Show when={findOpen()}>
        <div class="pt-find">
          <input
            ref={findInputRef}
            class="pt-find-input"
            type="text"
            placeholder={ctx.t("code.findPlaceholder")}
            value={findQuery()}
            onInput={(event) => setFindQuery((event.currentTarget as HTMLInputElement).value)}
            onKeyDown={onFindKeyDown}
            spellcheck={false}
          />
          <span class="pt-find-count">{findCount()}</span>
          <ui.Tooltip value={ctx.t("code.previous")}>
            <ui.IconButton icon="outline-arrow-left" label={ctx.t("code.previous")} onClick={() => moveMatch(-1)} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("code.next")}>
            <ui.IconButton icon="outline-arrow-right" label={ctx.t("code.next")} onClick={() => moveMatch(1)} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("code.caseSensitive")}>
            <ui.Button
              size="small"
              class={caseSensitive() ? "pt-toggle-active" : undefined}
              onClick={() => setCaseSensitive((v) => !v)}
            >
              Aa
            </ui.Button>
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("code.regex")}>
            <ui.Button
              size="small"
              class={useRegex() ? "pt-toggle-active" : undefined}
              onClick={() => setUseRegex((v) => !v)}
            >
              .*
            </ui.Button>
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("code.closeFind")}>
            <ui.IconButton icon="xmark-small" label={ctx.t("code.closeFind")} onClick={() => setFindOpen(false)} />
          </ui.Tooltip>
        </div>
      </Show>
      <Show when={lineOpen()}>
        <div class="pt-find">
          <input
            ref={lineInputRef}
            class="pt-find-input"
            type="text"
            placeholder={ctx.t("goto.placeholder")}
            value={lineDraft()}
            onInput={(event) => setLineDraft((event.currentTarget as HTMLInputElement).value)}
            onKeyDown={onLineKeyDown}
            spellcheck={false}
          />
          <ui.Tooltip value={ctx.t("goto.line")}>
            <ui.IconButton icon="enter" label={ctx.t("goto.line")} onClick={gotoLine} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("goto.close")}>
            <ui.IconButton icon="xmark-small" label={ctx.t("goto.close")} onClick={() => setLineOpen(false)} />
          </ui.Tooltip>
        </div>
      </Show>
      <div class="pt-code-scroll" ref={scrollRef} tabIndex={0} onKeyDown={onScrollKeyDown} style={{ "font-size": `${fontSize()}px` }}>
        <For each={lineIndexes()}>
          {(index) => (
            <div class="pt-code-line" data-line={index} onClick={onLineClick}>
              <span class="pt-gutter">{index + 1}</span>
              <span class="pt-line-content">
                <For each={segmentsFor(index)}>
                  {(segment) =>
                    segment.link !== undefined ? (
                      <span
                        class="pt-import"
                        title={ctx.t("code.importOpen")}
                        onClick={(event) => {
                          event.stopPropagation()
                          void openImport(segment.link!)
                        }}
                      >
                        {segment.text}
                      </span>
                    ) : segment.mark !== undefined ? (
                      <mark class="pt-mark">
                        <span class={segment.cls ? `tok-${segment.cls}` : undefined}>{segment.text}</span>
                      </mark>
                    ) : (
                      <span class={segment.cls ? `tok-${segment.cls}` : undefined}>{segment.text}</span>
                    )
                  }
                </For>
              </span>
            </div>
          )}
        </For>
        <Show when={lines().length > lineCap()}>
          <button class="pt-code-more" onClick={() => setLineCap((cap) => cap + LINE_CAP_STEP)}>
            {ctx.t("code.moreLines", { shown: visibleCount(), total: lines().length })}
          </button>
        </Show>
      </div>
      <div class="pt-viewer-info">
        <span>{props.language}</span>
        <span class="pt-viewer-dot">·</span>
        <span>{ctx.t("code.lines", { count: lines().length })}</span>
        <span class="pt-viewer-dot">·</span>
        <span>{ctx.t("code.chars", { count: props.text.length })}</span>
        <span class="pt-viewer-dot">·</span>
        <span>{props.encoding}</span>
        <Show when={props.truncated}>
          <span class="pt-viewer-dot">·</span>
          <span class="pt-viewer-warning">{ctx.t("code.truncated")}</span>
        </Show>
      </div>
    </div>
  )
}
