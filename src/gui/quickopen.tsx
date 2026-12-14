import { For, Show, createEffect, createSignal } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../rpc.js"
import type { ProjectFilesResult } from "../rpc.js"
import type { definition } from "./definition.js"
import { viewerTabId } from "./paths.js"
import type { SessionRef } from "@opencode/plugin/gui"

interface QuickOpenViewProps {
  session: SessionRef & { directory: string }
  /** Opens the file in the host's preview panel instead of a viewer tab. */
  onOpen?: (path: string, edit?: boolean) => void
}

/**
 * Subsequence fuzzy match: all query characters appear in order. Returns the
 * score (higher = tighter match, gaps subtract) or `undefined` when the query
 * is not a subsequence of the name.
 */
export function fuzzyScore(name: string, query: string): number | undefined {
  if (!query) return 0
  const lower = name.toLowerCase()
  let score = 0
  let cursor = 0
  for (const char of query.toLowerCase()) {
    const index = lower.indexOf(char, cursor)
    if (index < 0) return undefined
    score -= index - cursor
    cursor = index + 1
  }
  return score
}

const MAX_SHOWN = 50



/** Quick open tab (Ctrl+Shift+O): fuzzy search over the project files. */
export function QuickOpenView(props: QuickOpenViewProps) {
  const ctx = usePlugin<typeof definition>()
  const [query, setQuery] = createSignal("")
  const [files, setFiles] = createSignal<string[]>([])
  const [cursor, setCursor] = createSignal(0)

  createEffect(() => {
    const directory = props.session.directory
    void (async () => {
      try {
        const result = (await ctx.client.rpc(Explorer).projectFiles({ directory })) as ProjectFilesResult
        setFiles(result.files)
      } catch {
        setFiles([])
      }
    })()
  })

  /** Splits a name into chunks, marking the characters the query matched. */
  const highlighted = (name: string): { text: string; bold: boolean }[] => {
    const text = query().trim()
    if (!text) return [{ text: name, bold: false }]
    const matched = new Set<number>()
    let cursor = 0
    for (const char of text) {
      const index = name.toLowerCase().indexOf(char, cursor)
      if (index < 0) break
      matched.add(index)
      cursor = index + 1
    }
    const chunks: { text: string; bold: boolean }[] = []
    for (const [index, char] of Array.from(name).entries()) {
      const bold = matched.has(index)
      const last = chunks[chunks.length - 1]
      if (last && last.bold === bold) last.text += char
      else chunks.push({ text: char, bold })
    }
    return chunks
  }

  const matches = () => {
    const text = query().trim()
    if (!text) {
      // Empty query: recently opened files first.
      const recent = ctx.stores.prefs.value.recentFiles.slice(0, MAX_SHOWN).map((entry) => entry.split(/[\\/]/).pop() ?? entry)
      return recent.length > 0 ? recent : files().slice(0, MAX_SHOWN)
    }
    const scored: { name: string; score: number }[] = []
    for (const file of files()) {
      const score = fuzzyScore(file, text)
      if (score !== undefined) scored.push({ name: file, score })
    }
    scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    return scored.slice(0, MAX_SHOWN).map((item) => item.name)
  }

  const absoluteOf = (relative: string) =>
    /^[a-zA-Z]:[\\/]/.test(relative) || relative.startsWith("/")
      ? relative
      : `${props.session.directory.replace(/[\\/]$/, "")}\\${relative.split("/").join("\\")}`

  const togglePin = (relative: string) => {
    const absolute = absoluteOf(relative)
    ctx.stores.prefs.update((draft) => {
      const current = draft.pinnedFiles ?? []
      const pinned = current.filter((entry) => entry !== absolute)
      if (current.includes(absolute)) draft.pinnedFiles = pinned
      else draft.pinnedFiles = [absolute, ...pinned].slice(0, 20)
    })
  }

  const open = (relative: string, edit = false) => {
    const absolute = absoluteOf(relative)
    if (props.onOpen) props.onOpen(absolute, edit)
    else ctx.layout.open(`${ctx.id}:${viewerTabId(absolute, edit)}`, props.session, { tab: "select", background: true })
    ctx.stores.prefs.update((draft) => {
      const recent = draft.recentFiles.filter((entry) => entry !== absolute)
      recent.unshift(absolute)
      draft.recentFiles = recent.slice(0, 10)
    })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const list = matches()
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setCursor((value) => Math.min(value + 1, list.length - 1))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setCursor((value) => Math.max(value - 1, 0))
    } else if (event.key === "Home") {
      event.preventDefault()
      setCursor(0)
    } else if (event.key === "End") {
      event.preventDefault()
      setCursor(list.length - 1)
    } else if (event.key === "Enter") {
      event.preventDefault()
      const name = list[cursor()]
      if (!name) return
      if (event.ctrlKey || event.metaKey) open(name, true)
      else open(name)
    }
  }

  return (
    <div class="exp-quickopen" onKeyDown={onKeyDown}>
      <input
        class="exp-search-input"
        type="text"
        value={query()}
        placeholder={ctx.t("quickopen.placeholder")}
        onInput={(event) => {
          setQuery(event.currentTarget.value)
          setCursor(0)
        }}
      />
      <div class="exp-quickopen-list">
        <For each={matches()}>
          {(name, index) => (
            <div
              class="exp-quickopen-row"
              classList={{ cursor: index() === cursor() }}
              onClick={() => open(name)}
              onMouseEnter={() => setCursor(index())}
            >
              <button
                type="button"
                class="exp-quickopen-pin"
                title={ctx.t("hotlist.pinned")}
                onClick={(event) => {
                  event.stopPropagation()
                  togglePin(name)
                }}
              >
                {(ctx.stores.prefs.value.pinnedFiles ?? []).includes(absoluteOf(name)) ? "★" : "☆"}
              </button>
              <For each={highlighted(name)}>
                {(chunk) => (chunk.bold ? <b>{chunk.text}</b> : <span>{chunk.text}</span>)}
              </For>
            </div>
          )}
        </For>
        <Show when={matches().length === 0}>
          <div class="exp-search-status">{ctx.t("search.empty")}</div>
        </Show>
      </div>
    </div>
  )
}