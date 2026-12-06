import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { usePlugin, type MountedSession, type SessionScreen } from "@opencode/plugin/gui"
import { joinPath, openInViewer } from "./opener.js"
import { definition } from "./definition.js"

const RECENT_LIMIT = 20

interface QuickOpenItem {
  path: string
  label: string
  kind: "pinned" | "recent" | "result"
}

/** Vista «Obertura ràpida»: cerca fuzzy de fitxers del workspace + recents + fixats. */
export function QuickOpenView(props: { session: MountedSession; screen: SessionScreen }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const prefs = () => ctx.stores.prefs.value

  const [query, setQuery] = createSignal("")
  const [results, setResults] = createSignal<string[] | undefined>(undefined)
  const [selected, setSelected] = createSignal(0)

  let inputRef: HTMLInputElement | undefined
  let listRef: HTMLDivElement | undefined
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  let searchAbort: AbortController | undefined

  const root = () => props.screen.file.root

  const items = createMemo<QuickOpenItem[]>(() => {
    const found = results()
    if (found !== undefined) {
      return found.map((path) => ({ path: joinPath(root(), path), label: path, kind: "result" as const }))
    }
    const pins = prefs().pinnedFiles.map((path) => ({ path, label: path, kind: "pinned" as const }))
    const recents = prefs().recentFiles.slice(0, RECENT_LIMIT).map((path) => ({ path, label: path, kind: "recent" as const }))
    return [...pins, ...recents]
  })

  const close = () => {
    ctx.layout.close(`${ctx.id}:quickopen`, props.session)
  }

  const open = (path: string) => {
    openInViewer(ctx, path, props.session)
  }

  const isPinnedPath = (path: string) => prefs().pinnedFiles.includes(path)

  const togglePinPath = (path: string) => {
    ctx.stores.prefs.update((draft) => {
      draft.pinnedFiles = isPinnedPath(path)
        ? draft.pinnedFiles.filter((entry) => entry !== path)
        : [...draft.pinnedFiles, path]
    })
  }

  const onInput = (event: Event) => {
    const value = (event.currentTarget as HTMLInputElement).value
    setQuery(value)
    setSelected(0)
    clearTimeout(searchTimer)
    searchAbort?.abort()
    if (!value.trim()) {
      setResults(undefined)
      return
    }
    searchTimer = setTimeout(() => {
      const controller = new AbortController()
      searchAbort = controller
      props.screen.file
        .search(value, { kind: "file", limit: 50, signal: controller.signal })
        .then((found) => {
          if (!controller.signal.aborted) setResults(found)
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults([])
        })
    }, 120)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setSelected((index) => Math.min(index + 1, items().length - 1))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setSelected((index) => Math.max(index - 1, 0))
    } else if (event.key === "Enter") {
      event.preventDefault()
      const item = items()[selected()]
      if (item) open(item.path)
    } else if (event.key === "Escape") {
      event.preventDefault()
      close()
    }
  }

  // Manté la fila seleccionada dins la viewport.
  createEffect(() => {
    const index = selected()
    queueMicrotask(() => {
      listRef?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" })
    })
  })

  onMount(() => queueMicrotask(() => inputRef?.focus()))

  onCleanup(() => {
    clearTimeout(searchTimer)
    searchAbort?.abort()
  })

  const iconFor = (kind: QuickOpenItem["kind"]) =>
    kind === "pinned" ? "pin" : kind === "recent" ? "clock" : "file-document"

  return (
    <div class="pt-panel pt-quickopen">
      <div class="pt-toolbar">
        <input
          ref={inputRef}
          class="pt-search"
          type="text"
          placeholder={ctx.t("quickopen.placeholder")}
          value={query()}
          onInput={onInput}
          onKeyDown={onKeyDown}
          spellcheck={false}
        />
      </div>
      <div class="pt-body" ref={listRef}>
        <Show
          when={items().length > 0}
          fallback={<div class="pt-empty">{query().trim() ? ctx.t("quickopen.noResults") : ctx.t("quickopen.emptyHint")}</div>}
        >
          <For each={items()}>
            {(item, index) => (
              <div
                class="pt-row"
                classList={{ "pt-selected": index() === selected() }}
                data-index={index()}
                style={{ "padding-left": "12px" }}
                onClick={() => {
                  setSelected(index())
                  open(item.path)
                }}
                title={item.path}
              >
                <span class="pt-chevron" />
                <span class="pt-icon">
                  <ui.Icon name={iconFor(item.kind)} size="small" />
                </span>
                <span class="pt-name">{item.label}</span>
                <button
                  class="pt-quickopen-unpin"
                  title={isPinnedPath(item.path) ? ctx.t("pin.remove") : ctx.t("pin.add")}
                  onClick={(event) => {
                    event.stopPropagation()
                    togglePinPath(item.path)
                  }}
                >
                  <ui.Icon name={isPinnedPath(item.path) ? "xmark-small" : "pin"} size="small" />
                </button>
              </div>
            )}
          </For>
        </Show>
      </div>
      <div class="pt-quickopen-hint">{ctx.t("quickopen.hint")}</div>
    </div>
  )
}
