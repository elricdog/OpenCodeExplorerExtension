import { For, Show, createEffect, createSignal, onMount } from "solid-js"
import { usePlugin, type MountedSession, type SessionScreen } from "@opencode/plugin/gui"
import type { SearchMatch } from "../rpc.js"
import { openInViewer, type ViewerLayout } from "./opener.js"
import { requestLine, searchPrefill } from "./bus.js"
import { definition } from "./definition.js"
import { toolsRpc } from "./viewer/load.js"

interface FileGroup {
  relative: string
  path: string
  matches: SearchMatch[]
}

/** Vista «Cerca»: cerca de contingut als fitxers de text del projecte. */
export function SearchView(props: { session: MountedSession; screen: SessionScreen }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const rpc = toolsRpc(ctx.client)

  const [query, setQuery] = createSignal("")
  const [isRegex, setIsRegex] = createSignal(false)
  const [caseSensitive, setCaseSensitive] = createSignal(false)
  const [searching, setSearching] = createSignal(false)
  const [error, setError] = createSignal<string | undefined>()
  const [groups, setGroups] = createSignal<FileGroup[] | undefined>()
  const [scanned, setScanned] = createSignal(0)
  const [truncated, setTruncated] = createSignal(false)
  const [ran, setRan] = createSignal(false)

  let inputRef: HTMLInputElement | undefined

  const root = () => props.screen.file.root

  const run = async () => {
    const needle = query().trim()
    if (!needle || searching()) return
    setSearching(true)
    setError(undefined)
    try {
      const result = await rpc.searchInFiles({
        query: needle,
        directory: root(),
        isRegex: isRegex(),
        caseSensitive: caseSensitive(),
      })
      if (result.error) {
        setError(result.error)
        setGroups(undefined)
      } else {
        const byFile = new Map<string, FileGroup>()
        for (const match of result.results) {
          let group = byFile.get(match.relative)
          if (!group) {
            group = { relative: match.relative, path: match.path, matches: [] }
            byFile.set(match.relative, group)
          }
          group.matches.push(match)
        }
        setGroups([...byFile.values()])
        setScanned(result.scanned)
        setTruncated(result.truncated)
      }
      setRan(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setGroups(undefined)
      setRan(true)
    } finally {
      setSearching(false)
    }
  }

  // Preomplut des de «Troba referències» (bus entre panells).
  createEffect(() => {
    const request = searchPrefill()
    if (!request) return
    if (request.sessionID !== undefined && request.sessionID !== props.session.id) return
    setQuery(request.query)
    void run()
  })

  onMount(() => queueMicrotask(() => inputRef?.focus()))

  const viewerCtx = () => ctx as unknown as { id: string; layout: ViewerLayout }

  const openMatch = (match: SearchMatch) => {
    requestLine(match.path, match.line)
    openInViewer(viewerCtx(), match.path, props.session)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault()
      void run()
    }
  }

  const totalMatches = () => groups()?.reduce((sum, group) => sum + group.matches.length, 0) ?? 0

  return (
    <div class="pt-panel pt-find-view">
      <div class="pt-toolbar">
        <input
          ref={inputRef}
          class="pt-search"
          type="text"
          placeholder={ctx.t("find.placeholder")}
          value={query()}
          onInput={(event) => setQuery((event.currentTarget as HTMLInputElement).value)}
          onKeyDown={onKeyDown}
          spellcheck={false}
        />
        <ui.Tooltip value={ctx.t("find.caseSensitive")}>
          <ui.Button size="small" class={caseSensitive() ? "pt-toggle-active" : undefined} onClick={() => setCaseSensitive((value) => !value)}>
            Aa
          </ui.Button>
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("find.regex")}>
          <ui.Button size="small" class={isRegex() ? "pt-toggle-active" : undefined} onClick={() => setIsRegex((value) => !value)}>
            .*
          </ui.Button>
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("find.run")}>
          <ui.IconButton icon="magnifying-glass" label={ctx.t("find.run")} disabled={searching()} onClick={() => void run()} />
        </ui.Tooltip>
      </div>
      <div class="pt-body">
        <Show when={searching()}>
          <div class="pt-loading">
            <ui.Loader size="large" />
          </div>
        </Show>
        <Show when={!searching() && error()}>
          <div class="pt-empty">{error()}</div>
        </Show>
        <Show when={!searching() && !error() && ran() && groups() !== undefined && groups()!.length === 0}>
          <div class="pt-empty">{ctx.t("find.noResults")}</div>
        </Show>
        <Show when={!searching() && !error() && !ran()}>
          <div class="pt-empty">{ctx.t("find.emptyHint")}</div>
        </Show>
        <Show when={!searching() && !error() && groups() !== undefined && groups()!.length > 0}>
          <div class="pt-search-summary">
            <span>{ctx.t("find.results", { count: totalMatches(), files: groups()!.length })}</span>
            <span class="pt-search-scanned">{ctx.t("find.scanned", { count: scanned() })}</span>
            <Show when={truncated()}>
              <span class="pt-search-truncated">{ctx.t("find.truncated")}</span>
            </Show>
          </div>
          <For each={groups()}>
            {(group) => (
              <div class="pt-search-group">
                <div class="pt-search-file" title={group.path}>
                  <ui.Icon name="file-document" size="small" />
                  <span class="pt-search-file-name">{group.relative}</span>
                  <span class="pt-search-count">{group.matches.length}</span>
                </div>
                <For each={group.matches}>
                  {(match) => (
                    <div class="pt-search-match" title={group.path} onClick={() => openMatch(match)}>
                      <span class="pt-search-line">{match.line}</span>
                      <span class="pt-search-preview">
                        <span>{match.text.slice(0, match.matchStart)}</span>
                        <span class="pt-search-hit">{match.text.slice(match.matchStart, match.matchEnd)}</span>
                        <span>{match.text.slice(match.matchEnd)}</span>
                      </span>
                    </div>
                  )}
                </For>
              </div>
            )}
          </For>
        </Show>
      </div>
    </div>
  )
}
