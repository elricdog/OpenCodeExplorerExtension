import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { markDirty } from "./dirty.js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadTextResult } from "../../rpc.js"
import type { definition } from "../definition.js"
import { formatDate } from "../paneState.js"
import { highlightLine } from "./highlight.js"
import { languageOf } from "./kind.js"
import { shikiLangOf, shikiLine } from "./shiki.js"

const CONFLICT = "conflict"
const OVERSCAN = 8

/** Per-line highlight cache: "lang|dark|line" → html. */
const lineCache = new Map<string, string>()

interface LineProps {
  line: string
  index: number
  lang: string | undefined
  dark: boolean
  matched: boolean
}

/** One virtualized line: Shiki html when available, custom tokenizer otherwise. */
function Line(props: LineProps) {
  let code: HTMLSpanElement | undefined
  const [html, setHtml] = createSignal<string | undefined>(undefined)

  createEffect(() => {
    const key = `${props.lang ?? "custom"}|${props.dark}|${props.line}`
    const cached = lineCache.get(key)
    if (cached !== undefined) {
      setHtml(cached)
      return
    }
    let alive = true
    void shikiLine(props.line, props.lang, props.dark).then((result) => {
      if (!alive) return
      const value = result ?? highlightLine(props.line)
      lineCache.set(key, value)
      setHtml(value)
    })
    onCleanup(() => {
      alive = false
    })
  })

  createEffect(() => {
    if (code && html() !== undefined) code.innerHTML = html()!
  })

  return (
    <div class="exp-line" classList={{ "exp-line-match": props.matched }}>
      <span class="exp-lineno">{props.index + 1}</span>
      <span class="exp-code" ref={code} />
    </div>
  )
}

/** Code/text viewer: virtualized lines, Shiki highlighting, search, editing. */
export function TextViewer(props: { path: string; edit?: boolean }) {
  const ctx = usePlugin<typeof definition>()
  const [result, setResult] = createSignal<FsReadTextResult | undefined>(undefined)
  const [loading, setLoading] = createSignal(true)
  const [editing, setEditing] = createSignal(props.edit === true)
  // Follow the host's edit flag (F4 / preview) even after mount.
  createEffect(() => setEditing(props.edit === true))
  // Put the caret in the editor as soon as editing turns on.
  createEffect(() => {
    if (editing()) editorRef?.focus()
  })
  const [draft, setDraft] = createSignal("")
  const [dirty, setDirty] = createSignal(false)
  const [baseMtime, setBaseMtime] = createSignal(0)
  const [saving, setSaving] = createSignal(false)
  const [query, setQuery] = createSignal("")
  const [matchIndex, setMatchIndex] = createSignal(0)
  const [gotoText, setGotoText] = createSignal("")
  const [replaceQuery, setReplaceQuery] = createSignal("")
  const [replaceWith, setReplaceWith] = createSignal("")
  const [scrollTop, setScrollTop] = createSignal(0)
  const [viewport, setViewport] = createSignal(600)
  const [caret, setCaret] = createSignal("1:1")
  let scrollRef: HTMLDivElement | undefined
  let editorRef: HTMLTextAreaElement | undefined
  let searchRef: HTMLInputElement | undefined

  const updateCaret = () => {
    const el = editorRef
    if (!el) return
    const before = el.value.slice(0, el.selectionStart)
    const line = before.split("\n").length
    const col = before.length - before.lastIndexOf("\n")
    setCaret(`${line}:${col}`)
  }

  createEffect(() => {
    markDirty(props.path, dirty())
  })

  // Auto-reload when the file changes outside and we have no local edits.
  const watchTimer = setInterval(async () => {
    if (editing() || dirty()) return
    try {
      const stat = (await ctx.client.rpc(Explorer).fsStat({ path: props.path })) as { mtimeMs: number }
      if (stat.mtimeMs !== baseMtime()) void load()
    } catch {
      // ignore transient stat failures
    }
  }, 5000)
  onCleanup(() => {
    clearInterval(watchTimer)
    markDirty(props.path, false)
  })

  const dark = () => ctx.appearance.mode() === "dark"
  const fontSize = () => ctx.stores.prefs.value.viewerFontSize
  const rowHeight = () => Math.round(fontSize() * 1.5) + 3

  const load = async () => {
    setLoading(true)
    try {
      const text = (await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult
      setResult(text)
      const stat = (await ctx.client.rpc(Explorer).fsStat({ path: props.path })) as { mtimeMs: number }
      setBaseMtime(stat.mtimeMs ?? 0)
      // Seed the draft on first load and after saves; never clobber live edits.
      if (!editing() || !dirty()) setDraft(text.text ?? "")
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void load()
    setViewport(scrollRef?.offsetHeight ?? 600)
  })

  const lines = createMemo(() => (result()?.text ?? "").split("\n"))
  const lang = createMemo(() => shikiLangOf(props.path))

  const matches = createMemo(() => {
    const text = query().trim().toLowerCase()
    if (!text) return [] as number[]
    const found: number[] = []
    lines().forEach((line, index) => {
      if (line.toLowerCase().includes(text)) found.push(index)
    })
    return found
  })

  const matchedSet = createMemo(() => new Set(matches()))

  const scrollToLine = (index: number) => {
    const top = Math.max(0, index * rowHeight() - viewport() / 3)
    setScrollTop(top)
    scrollRef?.scrollTo({ top })
  }

  const stepMatch = (step: number) => {
    const list = matches()
    if (list.length === 0) return
    const next = (matchIndex() + step + list.length) % list.length
    setMatchIndex(next)
    // Center the matched line in the viewport.
    const top = Math.max(0, list[next] * rowHeight() - viewport() / 2 + rowHeight() / 2)
    setScrollTop(top)
    scrollRef?.scrollTo({ top })
  }

  const gotoLine = () => {
    const number = Number.parseInt(gotoText(), 10)
    if (!Number.isFinite(number)) return
    scrollToLine(Math.min(Math.max(number - 1, 0), lines().length - 1))
  }

  /** Replaces every occurrence of the query in the live draft. */
  const replaceAllDraft = () => {
    const needle = replaceQuery()
    if (!needle) return
    setDraft((value) => value.split(needle).join(replaceWith()))
    setDirty(true)
  }

  const copyAll = () => {
    void navigator.clipboard
      .writeText(result()?.text ?? "")
      .then(() => ctx.toast.show({ title: ctx.t("edit.copied") }))
      .catch(() => ctx.toast.show({ title: ctx.t("edit.copyFailed"), variant: "error" }))
  }

  const startEdit = () => {
    setDraft(result()?.text ?? "")
    setDirty(false)
    setEditing(true)
  }

  const save = async () => {
    if (saving()) return
    setSaving(true)
    try {
      const attempt = async (expectedMtimeMs?: number) =>
        (await ctx.client.rpc(Explorer).fsWriteText({
          path: props.path,
          text: draft(),
          encoding: result()?.encoding ?? "utf-8",
          expectedMtimeMs,
        })) as { ok: boolean; error?: string }
      let outcome = await attempt(baseMtime())
      if (!outcome.ok && outcome.error === CONFLICT) {
        const overwrite = await ctx.dialogs.confirm({
          title: ctx.t("edit.conflict.title"),
          description: ctx.t("edit.conflict.desc"),
          confirm: ctx.t("edit.conflict.overwrite"),
          danger: true,
        })
        if (!overwrite) return
        outcome = await attempt(undefined)
      }
      if (!outcome.ok) {
        ctx.toast.show({ title: outcome.error ?? "", variant: "error" })
        return
      }
      setDirty(false)
      await load()
      ctx.toast.show({ title: ctx.t("edit.saved") })
    } finally {
      setSaving(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const ctrl = event.ctrlKey || event.metaKey
    if (ctrl && (event.key === "f" || event.key === "F")) {
      event.preventDefault()
      searchRef?.focus()
      searchRef?.select()
      return
    }
    if (ctrl && (event.key === "s" || event.key === "S")) {
      event.preventDefault()
      if (editing()) void save()
      return
    }
    if (event.key === "F4" && !(event.target as HTMLElement)?.closest?.("textarea")) {
      event.preventDefault()
      if (editing()) {
        if (dirty()) {
          void ctx.dialogs
            .confirm({ title: ctx.t("edit.discard.title"), confirm: ctx.t("edit.discard"), danger: true })
            .then((ok) => {
              if (ok) {
                setEditing(false)
                setDirty(false)
                void load()
              }
            })
        } else {
          setEditing(false)
          setDirty(false)
          void load()
        }
      } else if (result()?.encoding !== "binary") {
        startEdit()
      }
    }
  }

  const total = () => lines().length
  const firstVisible = () => Math.max(0, Math.floor(scrollTop() / rowHeight()) - OVERSCAN)
  const lastVisible = () => Math.min(total(), Math.ceil((scrollTop() + viewport()) / rowHeight()) + OVERSCAN)
  const visible = createMemo(() => lines().slice(firstVisible(), lastVisible()))

  return (
    <div class="exp-viewer" tabIndex={0} onKeyDown={onKeyDown}>
      <div class="exp-viewer-bar">
        <span>{languageOf(props.path)}</span>
        <Show when={result()}>
          <span>{total()} línies</span>
          <span>{result()!.encoding}</span>
          <span>{result()!.size} B</span>
          <Show when={baseMtime() > 0}>
            <span title={ctx.t("viewer.mtime")}>{formatDate(baseMtime())}</span>
          </Show>
          <Show when={result()!.truncated}>
            <span class="exp-viewer-warn">{ctx.t("viewer.truncated")}</span>
          </Show>
          <Show when={editing()}>
            <span class="exp-viewer-edit-badge">
              {caret()} · {dirty() ? ctx.t("edit.dirty") : ctx.t("edit.editing")}
            </span>
          </Show>
        </Show>
        <Show when={result()?.error}>
          <span class="exp-viewer-warn">{result()!.error}</span>
        </Show>
        <span class="exp-viewer-actions">
          <input
            ref={searchRef}
            class="exp-viewer-search"
            type="text"
            placeholder={ctx.t("viewer.search")}
            value={query()}
            onInput={(event) => {
              setQuery(event.currentTarget.value)
              setMatchIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") stepMatch(event.shiftKey ? -1 : 1)
            }}
          />
          <Show when={query().trim() && !editing()}>
            <span class="exp-viewer-count">
              {matches().length === 0 ? "0" : `${matchIndex() + 1}/${matches().length}`}
            </span>
            <button type="button" title={ctx.t("viewer.prev")} disabled={matches().length === 0} onClick={() => stepMatch(-1)}>
              ↑
            </button>
            <button type="button" title={ctx.t("viewer.next")} disabled={matches().length === 0} onClick={() => stepMatch(1)}>
              ↓
            </button>
          </Show>
          <input
            class="exp-viewer-goto"
            type="text"
            placeholder={ctx.t("viewer.goto")}
            value={gotoText()}
            onInput={(event) => setGotoText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") gotoLine()
            }}
          />
          <button
            type="button"
            title={ctx.t("viewer.wrap")}
            classList={{ active: ctx.stores.prefs.value.viewerWrap }}
            onClick={() => ctx.stores.prefs.update((p) => { p.viewerWrap = !p.viewerWrap })}
          >
            ↵
          </button>
          <button type="button" title={ctx.t("viewer.fontMinus")} onClick={() => ctx.stores.prefs.update((p) => { p.viewerFontSize = Math.max(8, p.viewerFontSize - 1) })}>
            A-
          </button>
          <button type="button" title={ctx.t("viewer.fontPlus")} onClick={() => ctx.stores.prefs.update((p) => { p.viewerFontSize = Math.min(32, p.viewerFontSize + 1) })}>
            A+
          </button>
          <button type="button" title={ctx.t("viewer.copy")} onClick={copyAll}>
            ⧉
          </button>
          <button type="button" title={ctx.t("viewer.reload")} onClick={() => void load()}>
            ↻
          </button>
          <Show when={!editing()}>
            <button
              type="button"
              title={`${ctx.t("edit.edit")} (F4)`}
              disabled={loading() || result()?.encoding === "binary" || result()?.truncated === true}
              onClick={startEdit}
            >
              ✎
            </button>
          </Show>
          <Show when={editing()}>
            <button type="button" title={`${ctx.t("edit.save")} (Ctrl+S)`} disabled={!dirty() || saving()} onClick={() => void save()}>
              💾
            </button>
            <button
              type="button"
              title={ctx.t("edit.revert")}
              onClick={() => {
                setDraft(result()?.text ?? "")
                setDirty(false)
              }}
            >
              ↩
            </button>
            <input
              class="exp-editor-replace"
              type="text"
              placeholder={ctx.t("replace.find")}
              value={replaceQuery()}
              onInput={(event) => setReplaceQuery(event.currentTarget.value)}
            />
            <input
              class="exp-editor-replace"
              type="text"
              placeholder={ctx.t("replace.with")}
              value={replaceWith()}
              onInput={(event) => setReplaceWith(event.currentTarget.value)}
            />
            <button type="button" title={ctx.t("editor.replaceAll")} onClick={replaceAllDraft}>
              ⇄
            </button>
          </Show>
          <button
            type="button"
            title={ctx.t("edit.external")}
            onClick={() => {
              void ctx.client.rpc(Explorer).openInEditor({ path: props.path, editor: ctx.stores.prefs.value.editorApp })
            }}
          >
            ↗
          </button>
        </span>
      </div>
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <Show when={editing()}>
        <textarea
          ref={editorRef}
          class="exp-viewer-editor"
          classList={{ wrap: ctx.stores.prefs.value.viewerWrap }}
          spellcheck={false}
          value={draft()}
          style={{ "font-size": `${fontSize()}px` }}
          onInput={(event) => {
            setDraft(event.currentTarget.value)
            setDirty(true)
          }}
          onKeyUp={updateCaret}
          onClick={updateCaret}
        />
      </Show>
      <Show when={!editing() && !loading() && result()?.text !== undefined}>
        <div
          ref={scrollRef}
          class="exp-viewer-scroll"
          style={{ "--exp-row-h": `${rowHeight()}px` }}
          onScroll={(event) => {
            setScrollTop(event.currentTarget.scrollTop)
            setViewport(event.currentTarget.offsetHeight)
          }}
        >
          <div style={{ height: `${firstVisible() * rowHeight()}px` }} />
          <div class={ctx.stores.prefs.value.viewerWrap ? "exp-viewer-code-wrap" : ""} style={{ "font-size": `${fontSize()}px` }}>
            <For each={visible()}>
              {(line, offset) => (
                <Line
                  line={line}
                  index={firstVisible() + offset()}
                  lang={lang()}
                  dark={dark()}
                  matched={matchedSet().has(firstVisible() + offset())}
                />
              )}
            </For>
          </div>
          <div style={{ height: `${Math.max(0, total() - lastVisible()) * rowHeight()}px` }} />
        </div>
      </Show>
    </div>
  )
}
