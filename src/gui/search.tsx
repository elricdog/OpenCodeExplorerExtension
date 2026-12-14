import { For, Show, createSignal } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../rpc.js"
import type { SearchInFilesResult, SearchMatch } from "../rpc.js"
import type { definition } from "./definition.js"
import { viewerTabId } from "./paths.js"
import { ReplaceDialog } from "./tools.js"
import type { SessionRef } from "@opencode/plugin/gui"

interface SearchViewProps {
  session: SessionRef & { directory: string }
}

/** Groups matches per file, preserving order. */
function groupByFile(matches: SearchMatch[]): { path: string; relative: string; matches: SearchMatch[] }[] {
  const groups: { path: string; relative: string; matches: SearchMatch[] }[] = []
  const index = new Map<string, number>()
  for (const match of matches) {
    let slot = index.get(match.relative)
    if (slot === undefined) {
      slot = groups.length
      index.set(match.relative, slot)
      groups.push({ path: match.path, relative: match.relative, matches: [] })
    }
    groups[slot].matches.push(match)
  }
  return groups
}

/** Content search tab (Ctrl+Shift+F): plain or regex search with previews. */
export function SearchView(props: SearchViewProps) {
  const ctx = usePlugin<typeof definition>()
  const [query, setQuery] = createSignal(ctx.stores.prefs.value.lastSearch)
  const [isRegex, setIsRegex] = createSignal(false)
  const [caseSensitive, setCaseSensitive] = createSignal(false)
  const [wholeWord, setWholeWord] = createSignal(false)
  const [glob, setGlob] = createSignal("")
  const [result, setResult] = createSignal<SearchInFilesResult | undefined>(undefined)
  const [loading, setLoading] = createSignal(false)

  const run = async () => {
    const text = query().trim()
    if (!text) return
    ctx.stores.prefs.update((draft) => {
      draft.lastSearch = text
    })
    setLoading(true)
    try {
      // Whole-word mode (in plain mode) becomes a regex with word boundaries.
      const useRegex = isRegex() || wholeWord()
      const effective = wholeWord() && !isRegex() ? `\\b${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b` : text
      setResult(
        (await ctx.client.rpc(Explorer).searchInFiles({
          query: effective,
          directory: props.session.directory,
          isRegex: useRegex,
          caseSensitive: caseSensitive(),
          glob: glob().trim() || undefined,
        })) as SearchInFilesResult,
      )
    } catch (error) {
      setResult({ results: [], scanned: 0, truncated: false, error: error instanceof Error ? error.message : String(error) })
    } finally {
      setLoading(false)
    }
  }

  const open = (match: SearchMatch) => {
    ctx.layout.open(`${ctx.id}:${viewerTabId(match.path)}`, props.session, { tab: "select", background: true })
  }

  const groups = () => (result() ? groupByFile(result()!.results) : [])

  return (
    <div class="exp-search">
      <div class="exp-search-bar">
        <input
          class="exp-search-input"
          type="text"
          value={query()}
          placeholder={ctx.t("search.placeholder")}
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault()
              const first = groups()[0]?.matches[0]
              if (first) open(first)
              return
            }
            if (event.key === "Enter") void run()
          }}
        />
        <label class="exp-search-toggle" classList={{ active: isRegex() }}>
          <input type="checkbox" checked={isRegex()} onChange={(event) => setIsRegex(event.currentTarget.checked)} />
          .*
        </label>
        <label class="exp-search-toggle" classList={{ active: caseSensitive() }}>
          <input type="checkbox" checked={caseSensitive()} onChange={(event) => setCaseSensitive(event.currentTarget.checked)} />
          Aa
        </label>
        <label class="exp-search-toggle" classList={{ active: wholeWord() }} title={ctx.t("search.wholeWord")}>
          <input type="checkbox" checked={wholeWord()} onChange={(event) => setWholeWord(event.currentTarget.checked)} />
          Ab
        </label>
        <input
          class="exp-search-glob"
          type="text"
          placeholder="*.ts"
          value={glob()}
          onInput={(event) => setGlob(event.currentTarget.value)}
        />
        <button
          type="button"
          title={ctx.t("replace.title")}
          onClick={() => ctx.dialogs.open((dialog) => <ReplaceDialog directory={props.session.directory} onClose={() => dialog.close()} />)}
        >
          ⇄
        </button>
      </div>
      <Show when={loading()}>
        <div class="exp-search-status">…</div>
      </Show>
      <Show when={result()?.error}>
        <div class="exp-search-status exp-viewer-warn">{result()!.error}</div>
      </Show>
      <div class="exp-search-results">
        <For each={groups()}>
          {(group) => (
            <div class="exp-search-group">
              <div class="exp-search-file" title={group.path}>
                {group.relative}
                <span class="exp-search-count">{group.matches.length}</span>
              </div>
              <For each={group.matches}>
                {(match) => (
                  <div class="exp-search-match" onClick={() => open(match)} title={`${match.relative}:${match.line}`}>
                    <span class="exp-search-line">{match.line}</span>
                    <span class="exp-search-text">
                      {match.text.slice(0, match.matchStart)}
                      <b>{match.text.slice(match.matchStart, match.matchEnd)}</b>
                      {match.text.slice(match.matchEnd)}
                    </span>
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
        <Show when={result() && !loading() && groups().length === 0}>
          <div class="exp-search-status">{ctx.t("search.empty")}</div>
        </Show>
      </div>
      <Show when={result() && !loading()}>
        <div class="exp-search-status">
          {result()!.results.length} {ctx.t("search.results")} · {result()!.scanned} {ctx.t("search.scanned")}
          <Show when={result()!.truncated}> · {ctx.t("search.truncated")}</Show>
        </div>
      </Show>
    </div>
  )
}