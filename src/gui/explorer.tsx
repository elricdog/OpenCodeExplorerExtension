import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import {
  createKeyed,
  usePlugin,
  type FileNode,
  type MountedSession,
  type SessionScreen,
} from "@opencode/plugin/gui"
import { Changes } from "@opencode/plugin/gui/review"
import { OpenInApp } from "@opencode/plugin/gui/file"
import { PersonalTools, type FsEntry, type FsListResult } from "../rpc.js"
import { joinPath, openInViewer } from "./opener.js"
import { definition } from "./definition.js"
import { DirNode, entryIconName, type TreeHandlers } from "./tree.js"

interface MenuEntry {
  name: string
  absolute: string
  type: "file" | "directory"
  /** Workspace path when the entry belongs to the session's workspace. */
  workspacePath?: string
}

interface MenuState {
  x: number
  y: number
  entry: MenuEntry
}

const MENU_WIDTH = 230

function menuHeight(entry: MenuEntry): number {
  if (entry.type !== "file") return 90
  return entry.workspacePath ? 305 : 180
}

export function ExplorerView(props: { session: MountedSession; screen: SessionScreen }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const prefs = () => ctx.stores.prefs.value
  const mode = () => prefs().explorerMode

  // Project mode state.
  const [query, setQuery] = createSignal("")
  const [results, setResults] = createSignal<string[] | undefined>(undefined)

  // Computer mode state.
  const [computerPath, setComputerPath] = createSignal("")
  const [pathDraft, setPathDraft] = createSignal("")
  const [entries, setEntries] = createSignal<FsEntry[] | undefined>(undefined)
  const [parent, setParent] = createSignal("")
  const [home, setHome] = createSignal("")
  const [truncated, setTruncated] = createSignal(false)
  const [loading, setLoading] = createSignal(false)
  const [fsError, setFsError] = createSignal<string | undefined>(undefined)

  const [menu, setMenu] = createSignal<MenuState | null>(null)

  const changes = ctx.use(Changes)
  const openInApp = ctx.use(OpenInApp)

  // Keep the change markers loaded while this view shows them.
  createKeyed(changes, (live) => onCleanup(live.watch(props.screen, "files")))

  const kinds = () => {
    const live = changes()
    return live.status === "active" ? live.value.kinds(props.session) : undefined
  }

  const openInValue = createMemo(() => {
    const live = openInApp()
    return live.status === "active" ? live.value : undefined
  })

  onMount(() => {
    void props.screen.file.tree.sync("")
  })

  // --- Workspace search (project mode), debounced. ---
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  let searchAbort: AbortController | undefined

  const onSearchInput = (event: Event) => {
    const value = (event.currentTarget as HTMLInputElement).value
    setQuery(value)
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
        .search(value, { kind: "any", limit: 60, signal: controller.signal })
        .then((found) => {
          if (!controller.signal.aborted) setResults(found)
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults([])
        })
    }, 180)
  }

  onCleanup(() => {
    clearTimeout(searchTimer)
    searchAbort?.abort()
  })

  const refreshProject = () => {
    void props.screen.file.tree.sync("", { force: true })
  }

  // --- Computer mode navigation. ---
  const navigate = async (target: string) => {
    setComputerPath(target)
    setPathDraft(target)
    setLoading(true)
    setFsError(undefined)
    try {
      const response = (await ctx.client.rpc(PersonalTools).fsList({ path: target })) as FsListResult
      setEntries(response.entries ?? [])
      setParent(response.parent ?? "")
      setHome(response.home ?? "")
      setTruncated(response.truncated === true)
      if (response.error) setFsError(response.error)
    } catch (error) {
      setEntries([])
      setParent("")
      setTruncated(false)
      setFsError(error instanceof Error ? error.message : String(error))
    } finally {
      setLoading(false)
    }
  }

  // First time the computer mode shows, list the drives.
  createEffect(() => {
    if (mode() === "computer" && entries() === undefined && !loading()) void navigate("")
  })

  const visibleEntries = createMemo(() => {
    const list = entries() ?? []
    return prefs().showHidden ? list : list.filter((entry) => !entry.hidden)
  })

  const setMode = (next: "project" | "computer") => {
    ctx.stores.prefs.update((draft) => {
      draft.explorerMode = next
    })
  }

  const toggleHidden = () => {
    ctx.stores.prefs.update((draft) => {
      draft.showHidden = !draft.showHidden
    })
  }

  const onPathKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      const value = pathDraft().trim()
      if (value) void navigate(value)
    }
  }

  // --- Actions. ---
  const openFile = (path: string) => {
    openInViewer(ctx, joinPath(props.screen.file.root, path), props.session)
  }

  const openNative = (entry: MenuEntry) => {
    if (!entry.workspacePath) return
    ctx.layout.open(`file:${entry.workspacePath}`, props.session)
  }

  const launchDefault = (entry: MenuEntry) => {
    if (!ctx.desktop) return
    ctx.desktop.launch(entry.absolute).catch(() => {
      ctx.toast.show({ title: ctx.t("toast.launchFailed"), variant: "error" })
    })
  }

  const launchEditor = (entry: MenuEntry) => {
    const app = prefs().editorApp.trim()
    if (!ctx.desktop || !app) return
    ctx.desktop.launch(entry.absolute, app).catch(() => {
      ctx.toast.show({ title: ctx.t("toast.launchFailed"), variant: "error" })
    })
  }

  const reveal = (entry: MenuEntry) => {
    if (!ctx.desktop) return
    void ctx.desktop.reveal(entry.absolute).then((ok) => {
      if (!ok) ctx.toast.show({ title: ctx.t("toast.revealFailed"), variant: "error" })
    })
  }

  const copyPath = (entry: MenuEntry) => {
    void ctx.system.copy(entry.absolute).then(() => {
      ctx.toast.show({ title: ctx.t("toast.copied") })
    })
  }

  const attach = (entry: MenuEntry) => {
    if (!entry.workspacePath) return
    props.screen.composer.attach({ type: "file", path: entry.workspacePath })
    ctx.toast.show({ title: ctx.t("toast.attached") })
  }

  // --- Project tree handlers. ---
  const handlers: TreeHandlers = {
    onFileClick: openFile,
    onDirectoryClick: (path) => {
      const state = props.screen.file.tree.state(path)
      if (state?.expanded) props.screen.file.tree.collapse(path)
      else props.screen.file.tree.expand(path)
    },
    onRowContext: (event, node: FileNode) => {
      setMenu({
        x: event.clientX,
        y: event.clientY,
        entry: { name: node.name, absolute: node.absolute, type: node.type, workspacePath: node.path },
      })
    },
  }

  // --- Context menu. ---
  const closeMenu = () => setMenu(null)
  onMount(() => {
    const onDocumentClick = () => closeMenu()
    document.addEventListener("click", onDocumentClick)
    onCleanup(() => document.removeEventListener("click", onDocumentClick))
  })

  const menuX = () => {
    const state = menu()
    if (!state) return 0
    return Math.max(4, Math.min(state.x, window.innerWidth - MENU_WIDTH))
  }

  const menuY = () => {
    const state = menu()
    if (!state) return 0
    return Math.max(4, Math.min(state.y, window.innerHeight - menuHeight(state.entry)))
  }

  return (
    <div class="pt-panel">
      <div class="pt-toolbar">
        <ui.Tooltip value={ctx.t("mode.project")}>
          <ui.IconButton
            icon="workspace"
            label={ctx.t("mode.project")}
            pressed={mode() === "project"}
            onClick={() => setMode("project")}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("mode.computer")}>
          <ui.IconButton
            icon="monitor"
            label={ctx.t("mode.computer")}
            pressed={mode() === "computer"}
            onClick={() => setMode("computer")}
          />
        </ui.Tooltip>
        <span class="pt-gap" />
        <Show
          when={mode() === "computer"}
          fallback={
            <>
              <input
                class="pt-search"
                type="text"
                placeholder={ctx.t("search.placeholder")}
                value={query()}
                onInput={onSearchInput}
              />
              <ui.Tooltip value={ctx.t("refresh")}>
                <ui.IconButton icon="refresh" label={ctx.t("refresh")} onClick={refreshProject} />
              </ui.Tooltip>
              <Show when={openInValue()} keyed>
                {(value) => <value.Button screen={props.screen} session={props.session} />}
              </Show>
            </>
          }
        >
          <ui.Tooltip value={ctx.t("nav.up")}>
            <ui.IconButton
              icon="arrow-up"
              label={ctx.t("nav.up")}
              disabled={parent() === ""}
              onClick={() => void navigate(parent())}
            />
          </ui.Tooltip>
          <ui.Button size="small" onClick={() => home() && void navigate(home())}>
            {ctx.t("nav.home")}
          </ui.Button>
          <ui.Tooltip value={ctx.t("nav.hidden")}>
            <ui.IconButton
              icon={prefs().showHidden ? "eye" : "outline-eye-slash"}
              label={ctx.t("nav.hidden")}
              pressed={prefs().showHidden}
              onClick={toggleHidden}
            />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("refresh")}>
            <ui.IconButton icon="refresh" label={ctx.t("refresh")} onClick={() => void navigate(computerPath())} />
          </ui.Tooltip>
        </Show>
      </div>
      <Show when={mode() === "computer"}>
        <div class="pt-toolbar">
          <input
            class="pt-search"
            type="text"
            placeholder={ctx.t("nav.path")}
            value={pathDraft()}
            onInput={(event) => setPathDraft((event.currentTarget as HTMLInputElement).value)}
            onKeyDown={onPathKeyDown}
            spellcheck={false}
          />
        </div>
      </Show>
      <div class="pt-body">
        <Show when={mode() === "computer"}>
          <Show
            when={loading()}
            fallback={
              <Show
                when={fsError()}
                fallback={
                  <Show
                    when={visibleEntries().length > 0}
                    fallback={<div class="pt-empty">{ctx.t("tree.empty")}</div>}
                  >
                    <For each={visibleEntries()}>
                      {(entry) => (
                        <div
                          class="pt-row"
                          classList={{
                            "pt-dir": entry.type === "directory",
                          }}
                          style={{ "padding-left": "12px" }}
                          onClick={() => {
                            if (entry.type === "directory") void navigate(entry.path)
                            else openInViewer(ctx, entry.path, props.session)
                          }}
                          onContextMenu={(event) => {
                            event.preventDefault()
                            setMenu({
                              x: event.clientX,
                              y: event.clientY,
                              entry: { name: entry.name, absolute: entry.path, type: entry.type },
                            })
                          }}
                          title={entry.path}
                        >
                          <span class="pt-chevron" />
                          <span class="pt-icon">
                            <ui.Icon name={entryIconName(entry.name, entry.type)} size="small" />
                          </span>
                          <span class="pt-name">{entry.name}</span>
                        </div>
                      )}
                    </For>
                    <Show when={truncated()}>
                      <div class="pt-note">{ctx.t("fs.truncated", { count: (entries() ?? []).length })}</div>
                    </Show>
                  </Show>
                }
              >
                {(message) => <div class="pt-error">{message()}</div>}
              </Show>
            }
          >
            <div class="pt-loading">
              <ui.Loader size="large" />
            </div>
          </Show>
        </Show>
        <Show when={mode() !== "computer"}>
          <Show
            when={results() !== undefined}
            fallback={<DirNode screen={props.screen} path="" depth={0} kinds={kinds} handlers={handlers} />}
          >
            <div>
              <Show
                when={(results()?.length ?? 0) > 0}
                fallback={<div class="pt-empty">{ctx.t("tree.empty")}</div>}
              >
                <For each={results() ?? []}>
                  {(path) => (
                    <div
                      class="pt-row pt-file"
                      style={{ "padding-left": "12px" }}
                      onClick={() => openFile(path)}
                      title={path}
                    >
                      <span class="pt-chevron" />
                      <span class="pt-icon">
                        <ui.Icon name={entryIconName(path.split(/[\\/]/).pop() ?? path, "file")} size="small" />
                      </span>
                      <span class="pt-name">{path}</span>
                    </div>
                  )}
                </For>
              </Show>
            </div>
          </Show>
        </Show>
      </div>
      <Show when={menu()} keyed>
        {(state) => (
          <div
            class="pt-menu"
            classList={{ "pt-menu-dark": ctx.appearance.mode() === "dark" }}
            style={{ left: `${menuX()}px`, top: `${menuY()}px` }}
            onClick={(event) => event.stopPropagation()}
          >
            <Show when={state.entry.type === "file" && state.entry.workspacePath}>
              <button
                class="pt-menu-item"
                onClick={() => {
                  openFile(state.entry.workspacePath ?? "")
                  closeMenu()
                }}
              >
                <ui.Icon name="eye" size="small" /> {ctx.t("menu.openViewer")}
              </button>
              <button
                class="pt-menu-item"
                onClick={() => {
                  openNative(state.entry)
                  closeMenu()
                }}
              >
                <ui.Icon name="open-file" size="small" /> {ctx.t("menu.openNative")}
              </button>
              <button
                class="pt-menu-item"
                onClick={() => {
                  attach(state.entry)
                  closeMenu()
                }}
              >
                <ui.Icon name="paperclip" size="small" /> {ctx.t("menu.attach")}
              </button>
              <div class="pt-menu-separator" />
            </Show>
            <Show when={state.entry.type === "file"}>
              <button
                class="pt-menu-item"
                onClick={() => {
                  launchDefault(state.entry)
                  closeMenu()
                }}
              >
                <ui.Icon name="square-arrow-top-right" size="small" /> {ctx.t("menu.openDefault")}
              </button>
              <button
                class="pt-menu-item"
                onClick={() => {
                  launchEditor(state.entry)
                  closeMenu()
                }}
              >
                <ui.Icon name="code" size="small" /> {ctx.t("menu.openEditor")}
              </button>
              <div class="pt-menu-separator" />
            </Show>
            <button
              class="pt-menu-item"
              onClick={() => {
                copyPath(state.entry)
                closeMenu()
              }}
            >
              <ui.Icon name="copy" size="small" /> {ctx.t("menu.copyPath")}
            </button>
            <button
              class="pt-menu-item"
              onClick={() => {
                reveal(state.entry)
                closeMenu()
              }}
            >
              <ui.Icon name="folder" size="small" /> {ctx.t("menu.reveal")}
            </button>
          </div>
        )}
      </Show>
    </div>
  )
}
