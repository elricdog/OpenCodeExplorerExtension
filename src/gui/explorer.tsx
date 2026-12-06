import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, untrack } from "solid-js"
import {
  createKeyed,
  usePlugin,
  type FileNode,
  type MountedSession,
  type SessionScreen,
} from "@opencode/plugin/gui"
import { Changes } from "@opencode/plugin/gui/review"
import { OpenInApp } from "@opencode/plugin/gui/file"
import {
  PersonalTools,
  type FsDetailsEntry,
  type FsDetailsResult,
  type FsEntry,
  type FsListResult,
  type FsReadBytesResult,
  type FsStatResult,
} from "../rpc.js"
import { basenameOf, formatBytes, joinPath, openInViewer, toSlash } from "./opener.js"
import { definition, type Favorite } from "./definition.js"
import { explorerGoto } from "./bus.js"
import { kindOf, mimeOf } from "./viewer/kind.js"
import { base64ToBytes } from "./viewer/load.js"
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
  // Directory menus carry the favorites item plus a separator (30 + 9 px).
  if (entry.type !== "file") return 129
  // File menus carry the pin item (30 px).
  return entry.workspacePath ? 335 : 210
}

interface ComputerCache {
  path: string
  entries: FsEntry[] | undefined
  parent: string
  home: string
  truncated: boolean
  error: string | undefined
}

/**
 * Computer-mode navigation per session, kept outside the component: opening a
 * file in the viewer can unmount the explorer tab, and the current path must
 * survive that remount instead of falling back to the drive list.
 */
const computerCache = new Map<string, ComputerCache>()

/** Gallery thumbnails: size cap per image, max images per listing and fetch concurrency. */
const THUMB_MAX_BYTES = 4 * 1024 * 1024
const THUMB_MAX_COUNT = 60
const THUMB_CONCURRENCY = 6

/**
 * Caché LRU de miniatures: URL de blob compartides entre llistes, clau
 * path+mida+mtime. Les URL pertanyen a la caché (es revocen en desallotjar),
 * no al component, per tant navegar endavant/endarrere no torna a descarregar.
 */
const THUMB_CACHE_LIMIT = 120
const thumbCache = new Map<string, { url: string; lastUsed: number }>()

function thumbCacheGet(key: string): string | undefined {
  const entry = thumbCache.get(key)
  if (!entry) return undefined
  thumbCache.delete(key)
  entry.lastUsed = Date.now()
  thumbCache.set(key, entry)
  return entry.url
}

function thumbCacheSet(key: string, url: string): void {
  thumbCache.set(key, { url, lastUsed: Date.now() })
  while (thumbCache.size > THUMB_CACHE_LIMIT) {
    const oldest = thumbCache.keys().next()
    if (oldest.done) break
    const evicted = thumbCache.get(oldest.value)
    thumbCache.delete(oldest.value)
    if (evicted) URL.revokeObjectURL(evicted.url)
  }
}

/** Uppercase extension badge for a file name ("" when there is none or it is too long). */
function extOf(name: string): string {
  const dot = name.lastIndexOf(".")
  if (dot <= 0 || dot === name.length - 1) return ""
  const ext = name.slice(dot + 1)
  return ext.length <= 4 ? ext.toUpperCase() : ""
}

/** Root of a path: drive root on Windows (X:/), "/" elsewhere. */
function rootOfPath(value: string): string {
  const match = /^([A-Za-z]):/.exec(toSlash(value))
  return match ? `${match[1]}:/` : "/"
}

function pad2(value: number): string {
  return String(value).padStart(2, "0")
}

function formatDate(ms: number): string {
  if (!ms) return "—"
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function formatDateTime(ms: number): string {
  if (!ms) return "—"
  const date = new Date(ms)
  return `${formatDate(ms)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function ExplorerView(props: { session: MountedSession; screen: SessionScreen }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const prefs = () => ctx.stores.prefs.value
  const mode = () => prefs().explorerMode

  // Project mode state.
  const [query, setQuery] = createSignal("")
  const [results, setResults] = createSignal<string[] | undefined>(undefined)

  // Computer mode state, restored from the per-session cache when the view remounts.
  const sessionId = props.session.id
  const cached = computerCache.get(sessionId)
  const [computerPath, setComputerPath] = createSignal(cached?.path ?? "")
  const [pathDraft, setPathDraft] = createSignal(cached?.path ?? "")
  const [entries, setEntries] = createSignal<FsEntry[] | undefined>(cached?.entries)
  const [parent, setParent] = createSignal(cached?.parent ?? "")
  const [home, setHome] = createSignal(cached?.home ?? "")
  const [truncated, setTruncated] = createSignal(cached?.truncated ?? false)
  const [loading, setLoading] = createSignal(false)
  const [fsError, setFsError] = createSignal<string | undefined>(cached?.error)

  const remember = () => {
    computerCache.set(sessionId, {
      path: computerPath(),
      entries: entries(),
      parent: parent(),
      home: home(),
      truncated: truncated(),
      error: fsError(),
    })
  }

  // --- View style (list vs gallery) and gallery thumbnails. ---
  const view = () => prefs().explorerView
  const setViewMode = (next: "list" | "gallery") => {
    ctx.stores.prefs.update((draft) => {
      draft.explorerView = next
    })
  }

  const [thumbs, setThumbs] = createSignal<Map<string, string>>(new Map())
  let thumbGen = 0

  const clearThumbs = () => {
    thumbGen += 1
    setThumbs(new Map())
  }

  const loadThumb = async (entry: FsEntry, generation: number) => {
    try {
      const rpc = ctx.client.rpc(PersonalTools)
      const stat = (await rpc.fsStat({ path: entry.path })) as FsStatResult
      if (generation !== thumbGen) return
      if (stat.error || stat.size === 0 || stat.size > THUMB_MAX_BYTES) return
      const key = `${entry.path}|${stat.size}|${stat.mtimeMs}`
      const cachedUrl = thumbCacheGet(key)
      if (cachedUrl) {
        setThumbs((previous) => {
          const next = new Map(previous)
          next.set(entry.path, cachedUrl)
          return next
        })
        return
      }
      const result = (await rpc.fsReadBytes({ path: entry.path, maxBytes: stat.size })) as FsReadBytesResult
      if (generation !== thumbGen) return
      if (result.error || result.truncated || !result.data) return
      const bytes = base64ToBytes(result.data)
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeOf(entry.path, kindOf(entry.path)) })
      const url = URL.createObjectURL(blob)
      thumbCacheSet(key, url)
      setThumbs((previous) => {
        const next = new Map(previous)
        next.set(entry.path, url)
        return next
      })
    } catch {
      // Sense miniature: la fitxa cau a la icona del tipus de fitxer.
    }
  }

  const loadThumbs = async (list: FsEntry[]) => {
    clearThumbs()
    const generation = thumbGen
    const candidates = list
      .filter((entry) => entry.type === "file" && (kindOf(entry.path) === "image" || kindOf(entry.path) === "svg"))
      .slice(0, THUMB_MAX_COUNT)
    for (let start = 0; start < candidates.length; start += THUMB_CONCURRENCY) {
      const chunk = candidates.slice(start, start + THUMB_CONCURRENCY)
      await Promise.all(chunk.map((entry) => loadThumb(entry, generation)))
      if (generation !== thumbGen) return
    }
  }

  // Reload the thumbnails whenever the gallery listing changes.
  createEffect(() => {
    const currentMode = mode()
    const currentView = view()
    const list = entries()
    if (currentMode !== "computer" || currentView !== "gallery" || list === undefined) {
      clearThumbs()
      return
    }
    void loadThumbs(list)
  })

  onCleanup(clearThumbs)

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
      remember()
    }
  }

  // First time the computer mode shows (or after a remount without cached
  // entries), list the drives — or the remembered folder when there is one.
  createEffect(() => {
    if (mode() === "computer" && entries() === undefined && !loading()) void navigate(computerPath() || "")
  })

  // Breadcrumb requests from the viewer (bus): jump to the folder.
  createEffect(() => {
    const request = explorerGoto()
    if (!request) return
    if (request.sessionID !== undefined && request.sessionID !== props.session.id) return
    untrack(() => {
      if (mode() !== "computer") ctx.stores.prefs.update((draft) => { draft.explorerMode = "computer" })
    })
    void navigate(request.path)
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

  // --- «Home» button target: the configured folder, else the session's project folder. ---
  const homeTarget = () => {
    const custom = prefs().homePath.trim()
    if (custom) return custom
    const root = props.screen.file.root
    if (root) return root
    return home()
  }

  // --- Quick navigation entries shown at the top of the listing. ---
  const showParent = () => parent() !== ""
  const rootTarget = () => rootOfPath(computerPath())
  const showRoot = () => {
    const current = computerPath()
    return current !== "" && normPath(rootTarget()) !== normPath(current)
  }

  // --- Navegació de teclat (mode Ordinador, vista de llista). ---
  const [focusedIndex, setFocusedIndex] = createSignal(-1)
  let typeAheadBuffer = ""
  let typeAheadTimer: ReturnType<typeof setTimeout> | undefined
  let listBodyRef: HTMLDivElement | undefined

  const navItems = createMemo(() => {
    const items: Array<{ kind: "parent" | "root" | "entry"; entry?: FsEntry }> = []
    if (showParent()) items.push({ kind: "parent" })
    if (showRoot()) items.push({ kind: "root" })
    for (const entry of visibleEntries()) items.push({ kind: "entry", entry })
    return items
  })

  const navMeta = createMemo(() => {
    const byPath = new Map<string, number>()
    let parentIndex = -1
    let rootIndex = -1
    navItems().forEach((item, index) => {
      if (item.kind === "parent") parentIndex = index
      else if (item.kind === "root") rootIndex = index
      else if (item.entry) byPath.set(item.entry.path, index)
    })
    return { parentIndex, rootIndex, byPath }
  })

  // El focus es reinicia quan canvia la llista.
  createEffect(() => {
    entries()
    setFocusedIndex(-1)
  })

  // Manté la fila focada dins la viewport.
  createEffect(() => {
    const index = focusedIndex()
    if (index < 0) return
    queueMicrotask(() => {
      listBodyRef?.querySelector(`[data-nav="${index}"]`)?.scrollIntoView({ block: "nearest" })
    })
  })

  const activateItem = (item: { kind: "parent" | "root" | "entry"; entry?: FsEntry } | undefined) => {
    if (!item) return
    if (item.kind === "parent") void navigate(parent())
    else if (item.kind === "root") void navigate(rootTarget())
    else if (item.entry) {
      if (item.entry.type === "directory") void navigate(item.entry.path)
      else openInViewer(ctx, item.entry.path, props.session)
    }
  }

  // type-ahead: les tecles s'acumulen i salten a la primera entrada que hi coincideix.
  const typeAheadSearch = () => {
    clearTimeout(typeAheadTimer)
    typeAheadTimer = setTimeout(() => {
      typeAheadBuffer = ""
    }, 600)
    const items = navItems()
    if (items.length === 0) return
    const start = focusedIndex()
    for (let offset = 1; offset <= items.length; offset += 1) {
      const index = start < 0 ? offset - 1 : (start + offset) % items.length
      const item = items[index]
      const name = item.kind === "entry" ? (item.entry?.name ?? "") : item.kind === "parent" ? ".." : rootTarget()
      if (name.toLowerCase().startsWith(typeAheadBuffer)) {
        setFocusedIndex(index)
        return
      }
    }
  }

  const onListKeyDown = (event: KeyboardEvent) => {
    if (mode() !== "computer" || view() !== "list") return
    const total = navItems().length
    if (total === 0) return
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setFocusedIndex((index) => Math.min(index + 1, total - 1))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setFocusedIndex((index) => Math.max(index - 1, 0))
    } else if (event.key === "Home") {
      event.preventDefault()
      setFocusedIndex(0)
    } else if (event.key === "End") {
      event.preventDefault()
      setFocusedIndex(total - 1)
    } else if (event.key === "Enter") {
      event.preventDefault()
      activateItem(navItems()[focusedIndex()])
    } else if (event.key === "Backspace") {
      event.preventDefault()
      typeAheadBuffer = typeAheadBuffer.slice(0, -1)
      typeAheadSearch()
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      typeAheadBuffer += event.key.toLowerCase()
      typeAheadSearch()
    }
  }

  const focusRow = (index: number) => {
    listBodyRef?.focus()
    setFocusedIndex(index)
  }

  onCleanup(() => clearTimeout(typeAheadTimer))

  // --- Details line (list mode): size, dates and attributes per entry. ---
  const detailsOn = () => prefs().explorerDetails
  const [details, setDetails] = createSignal<Map<string, FsDetailsEntry> | undefined>(undefined)
  let detailsGen = 0

  const toggleDetails = () => {
    ctx.stores.prefs.update((draft) => {
      draft.explorerDetails = !draft.explorerDetails
    })
  }

  // Fetch the metadata whenever the listing changes with details enabled.
  createEffect(() => {
    const active = mode() === "computer" && view() === "list" && detailsOn()
    const list = entries()
    if (!active || list === undefined) return
    const current = ++detailsGen
    setDetails(undefined)
    if (list.length === 0) return
    void (async () => {
      try {
        const result = (await ctx.client.rpc(PersonalTools).fsDetails({
          paths: list.map((entry) => entry.path),
        })) as FsDetailsResult
        if (current !== detailsGen) return
        const map = new Map<string, FsDetailsEntry>()
        for (const item of result.entries ?? []) map.set(item.path, item)
        setDetails(map)
      } catch {
        if (current !== detailsGen) return
        setDetails(new Map())
      }
    })()
  })

  const detailsMeta = (entry: FsEntry): string => {
    const info = details()?.get(entry.path)
    if (!info) return "…"
    if (info.error) return info.error
    const parts: string[] = []
    if (info.isFile) parts.push(formatBytes(info.size, ctx.locale.locale()))
    parts.push(formatDate(info.mtimeMs))
    parts.push(formatDate(info.birthtimeMs))
    if (info.readonly) parts.push("RO")
    return parts.join(" · ")
  }

  const detailsTitle = (entry: FsEntry): string => {
    const info = details()?.get(entry.path)
    if (!info || info.error) return entry.path
    const lines: string[] = []
    lines.push(
      info.isFile
        ? `${ctx.t("details.size")}: ${formatBytes(info.size, ctx.locale.locale())}`
        : ctx.t("details.folder"),
    )
    lines.push(`${ctx.t("details.modified")}: ${formatDateTime(info.mtimeMs)}`)
    lines.push(`${ctx.t("details.created")}: ${formatDateTime(info.birthtimeMs)}`)
    if (info.readonly) lines.push(ctx.t("details.readonly"))
    return lines.join(" · ")
  }

  // --- Favorites: folders marked for quick access, stored in the prefs. ---
  const [favMenuOpen, setFavMenuOpen] = createSignal(false)
  const [favDialogOpen, setFavDialogOpen] = createSignal(false)
  const [newFavPath, setNewFavPath] = createSignal("")
  const [newFavName, setNewFavName] = createSignal("")
  const [favFormError, setFavFormError] = createSignal<string | undefined>(undefined)

  const favorites = (): readonly Favorite[] => prefs().favorites

  const normPath = (value: string) => {
    const slash = toSlash(value).replace(/\/+$/, "")
    return ctx.desktop?.os === "windows" ? slash.toLowerCase() : slash
  }

  const isFavorite = (absolute: string) => favorites().some((fav) => normPath(fav.path) === normPath(absolute))

  const updateFavorites = (fn: (list: Favorite[]) => Favorite[]) => {
    ctx.stores.prefs.update((draft) => {
      draft.favorites = fn([...draft.favorites])
    })
  }

  const addFavorite = async (rawPath: string, rawName?: string): Promise<boolean> => {
    const path = rawPath.trim()
    if (!path) return false
    setFavFormError(undefined)
    try {
      const stat = (await ctx.client.rpc(PersonalTools).fsStat({ path })) as FsStatResult
      if (stat.error || !stat.isDirectory) {
        setFavFormError(ctx.t("fav.invalidPath"))
        return false
      }
    } catch {
      setFavFormError(ctx.t("fav.invalidPath"))
      return false
    }
    const clean = toSlash(path).replace(/\/+$/, "") || path
    if (isFavorite(clean)) {
      setFavFormError(ctx.t("fav.duplicate"))
      return false
    }
    const name = (rawName ?? "").trim() || basenameOf(clean)
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `fav-${Date.now()}-${Math.random().toString(36).slice(2)}`
    updateFavorites((list) => [...list, { id, name, path: clean }])
    ctx.toast.show({ title: ctx.t("fav.added") })
    return true
  }

  const removeFavorite = (id: string) => {
    updateFavorites((list) => list.filter((fav) => fav.id !== id))
    ctx.toast.show({ title: ctx.t("fav.removed") })
  }

  const renameFavorite = (id: string, name: string) => {
    const clean = name.trim()
    if (!clean) return
    updateFavorites((list) => list.map((fav) => (fav.id === id ? { ...fav, name: clean } : fav)))
  }

  const moveFavorite = (id: string, delta: number) => {
    updateFavorites((list) => {
      const index = list.findIndex((fav) => fav.id === id)
      const target = index + delta
      if (index < 0 || target < 0 || target >= list.length) return list
      const next = [...list]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  const isPinnedFile = (path: string) => prefs().pinnedFiles.includes(path)

  const togglePinFile = (entry: MenuEntry) => {
    ctx.stores.prefs.update((draft) => {
      draft.pinnedFiles = isPinnedFile(entry.absolute)
        ? draft.pinnedFiles.filter((path) => path !== entry.absolute)
        : [...draft.pinnedFiles, entry.absolute]
    })
  }

  const toggleFavoriteDir = (entry: MenuEntry) => {
    if (entry.type !== "directory") return
    if (isFavorite(entry.absolute)) {
      const found = favorites().find((fav) => normPath(fav.path) === normPath(entry.absolute))
      if (found) removeFavorite(found.id)
    } else {
      void addFavorite(entry.absolute)
    }
  }

  const submitNewFavorite = async () => {
    const ok = await addFavorite(newFavPath(), newFavName())
    if (ok) {
      setNewFavPath("")
      setNewFavName("")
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

  // --- Context menu & favorites dropdown. ---
  const closeMenu = () => setMenu(null)
  onMount(() => {
    const onDocumentClick = (event: Event) => {
      closeMenu()
      const target = event.target as HTMLElement | null
      if (target && typeof target.closest === "function" && target.closest(".pt-fav-wrap")) return
      setFavMenuOpen(false)
    }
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
          <ui.Button
            size="small"
            onClick={() => {
              const target = homeTarget()
              if (target) void navigate(target)
            }}
          >
            {ctx.t("nav.home")}
          </ui.Button>
          <div class="pt-fav-wrap">
            <ui.Tooltip value={ctx.t("nav.favorites")}>
              <ui.IconButton
                icon="pin"
                label={ctx.t("nav.favorites")}
                pressed={favMenuOpen()}
                onClick={() => setFavMenuOpen((value) => !value)}
              />
            </ui.Tooltip>
            <Show when={favMenuOpen()}>
              <div class="pt-fav-menu" classList={{ "pt-menu-dark": ctx.appearance.mode() === "dark" }}>
                <Show
                  when={favorites().length > 0}
                  fallback={<div class="pt-fav-empty">{ctx.t("fav.none")}</div>}
                >
                  <For each={favorites()}>
                    {(fav) => (
                      <button
                        class="pt-menu-item"
                        title={fav.path}
                        onClick={() => {
                          setFavMenuOpen(false)
                          void navigate(fav.path)
                        }}
                      >
                        <ui.Icon name="folder" size="small" />
                        <span class="pt-fav-name">{fav.name}</span>
                      </button>
                    )}
                  </For>
                </Show>
                <div class="pt-menu-separator" />
                <button
                  class="pt-menu-item"
                  onClick={() => {
                    setFavMenuOpen(false)
                    setFavDialogOpen(true)
                  }}
                >
                  <ui.Icon name="sliders" size="small" /> {ctx.t("fav.manage")}
                </button>
              </div>
            </Show>
          </div>
          <ui.Tooltip value={view() === "gallery" ? ctx.t("view.list") : ctx.t("view.gallery")}>
            <ui.IconButton
              icon={view() === "gallery" ? "bullet-list" : "dot-grid"}
              label={view() === "gallery" ? ctx.t("view.list") : ctx.t("view.gallery")}
              onClick={() => setViewMode(view() === "gallery" ? "list" : "gallery")}
            />
          </ui.Tooltip>
          <Show when={view() === "list"}>
            <ui.Tooltip value={ctx.t("details.toggle")}>
              <ui.IconButton
                icon="info"
                label={ctx.t("details.toggle")}
                pressed={detailsOn()}
                onClick={toggleDetails}
              />
            </ui.Tooltip>
          </Show>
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
      <div class="pt-body" ref={listBodyRef} tabIndex={0} onKeyDown={onListKeyDown}>
        <Show when={mode() === "computer"}>
          <Show
            when={loading()}
            fallback={
              <Show
                when={fsError()}
                fallback={
                  <Show
                    when={view() === "gallery"}
                    fallback={
                      <Show
                        when={showParent() || showRoot() || visibleEntries().length > 0}
                        fallback={<div class="pt-empty">{ctx.t("tree.empty")}</div>}
                      >
                        <Show when={showParent()}>
                          <div
                            class="pt-row"
                            classList={{ "pt-row-focused": focusedIndex() === navMeta().parentIndex }}
                            style={{ "padding-left": "12px" }}
                            data-nav={navMeta().parentIndex}
                            onClick={() => {
                              focusRow(navMeta().parentIndex)
                              void navigate(parent())
                            }}
                            title={parent()}
                          >
                            <span class="pt-chevron" />
                            <span class="pt-icon">
                              <ui.Icon name="folder" size="small" />
                            </span>
                            <span class="pt-name">..</span>
                          </div>
                        </Show>
                        <Show when={showRoot()}>
                          <div
                            class="pt-row"
                            classList={{ "pt-row-focused": focusedIndex() === navMeta().rootIndex }}
                            style={{ "padding-left": "12px" }}
                            data-nav={navMeta().rootIndex}
                            onClick={() => {
                              focusRow(navMeta().rootIndex)
                              void navigate(rootTarget())
                            }}
                            title={rootTarget()}
                          >
                            <span class="pt-chevron" />
                            <span class="pt-icon">
                              <ui.Icon name="folder" size="small" />
                            </span>
                            <span class="pt-name">{rootTarget()}</span>
                          </div>
                        </Show>
                        <For each={visibleEntries()}>
                          {(entry) => (
                            <div
                              class="pt-row"
                              classList={{
                                "pt-dir": entry.type === "directory",
                                "pt-row-col": detailsOn(),
                                "pt-row-focused": focusedIndex() === navMeta().byPath.get(entry.path),
                              }}
                              style={{ "padding-left": "12px" }}
                              data-nav={navMeta().byPath.get(entry.path)}
                              onClick={() => {
                                focusRow(navMeta().byPath.get(entry.path) ?? -1)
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
                              title={detailsOn() ? detailsTitle(entry) : entry.path}
                            >
                              <div class="pt-row-main">
                                <span class="pt-chevron" />
                                <span class="pt-icon">
                                  <ui.Icon name={entryIconName(entry.name, entry.type)} size="small" />
                                </span>
                                <span class="pt-name">{entry.name}</span>
                              </div>
                              <Show when={detailsOn()}>
                                <span class="pt-row-meta">{detailsMeta(entry)}</span>
                              </Show>
                            </div>
                          )}
                        </For>
                        <Show when={truncated()}>
                          <div class="pt-note">{ctx.t("fs.truncated", { count: (entries() ?? []).length })}</div>
                        </Show>
                      </Show>
                    }
                  >
                    <Show
                      when={showParent() || showRoot() || visibleEntries().length > 0}
                      fallback={<div class="pt-empty">{ctx.t("tree.empty")}</div>}
                    >
                      <div class="pt-gallery">
                        <Show when={showParent()}>
                          <div class="pt-tile" title={parent()} onClick={() => void navigate(parent())}>
                            <span class="pt-tile-icon">
                              <ui.Icon name="folder" size="large" />
                            </span>
                            <span class="pt-tile-name">..</span>
                          </div>
                        </Show>
                        <Show when={showRoot()}>
                          <div class="pt-tile" title={rootTarget()} onClick={() => void navigate(rootTarget())}>
                            <span class="pt-tile-icon">
                              <ui.Icon name="folder" size="large" />
                            </span>
                            <span class="pt-tile-name">{rootTarget()}</span>
                          </div>
                        </Show>
                        <For each={visibleEntries()}>
                          {(entry) => (
                            <div
                              class="pt-tile"
                              title={entry.path}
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
                            >
                              <Show
                                when={thumbs().get(entry.path)}
                                keyed
                                fallback={
                                  <span class="pt-tile-icon">
                                    <ui.Icon name={entryIconName(entry.name, entry.type)} size="large" />
                                    <Show when={extOf(entry.name)}>
                                      <span class="pt-tile-ext">{extOf(entry.name)}</span>
                                    </Show>
                                  </span>
                                }
                              >
                                {(url) => (
                                  <img class="pt-tile-thumb" src={url} alt="" loading="lazy" draggable={false} />
                                )}
                              </Show>
                              <span class="pt-tile-name">{entry.name}</span>
                            </div>
                          )}
                        </For>
                        <Show when={truncated()}>
                          <div class="pt-note pt-gallery-note">
                            {ctx.t("fs.truncated", { count: (entries() ?? []).length })}
                          </div>
                        </Show>
                      </div>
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
              <button
                class="pt-menu-item"
                onClick={() => {
                  togglePinFile(state.entry)
                  closeMenu()
                }}
              >
                <ui.Icon name={isPinnedFile(state.entry.absolute) ? "xmark-small" : "pin"} size="small" />
                {isPinnedFile(state.entry.absolute) ? ctx.t("pin.remove") : ctx.t("pin.add")}
              </button>
              <div class="pt-menu-separator" />
            </Show>
            <Show when={state.entry.type === "directory"}>
              <button
                class="pt-menu-item"
                onClick={() => {
                  toggleFavoriteDir(state.entry)
                  closeMenu()
                }}
              >
                <ui.Icon name={isFavorite(state.entry.absolute) ? "xmark-small" : "pin"} size="small" />
                {isFavorite(state.entry.absolute) ? ctx.t("fav.menuRemove") : ctx.t("fav.menuAdd")}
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
      <Show when={favDialogOpen()}>
        <div
          class="pt-fav-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) setFavDialogOpen(false)
          }}
        >
          <div class="pt-fav-dialog" classList={{ "pt-dark": ctx.appearance.mode() === "dark" }}>
            <div class="pt-fav-head">
              <span class="pt-fav-title">{ctx.t("fav.dialogTitle")}</span>
              <ui.IconButton icon="xmark-small" label={ctx.t("fav.close")} onClick={() => setFavDialogOpen(false)} />
            </div>
            <div class="pt-fav-list">
              <Show when={favorites().length > 0} fallback={<div class="pt-note">{ctx.t("fav.none")}</div>}>
                <For each={favorites()}>
                  {(fav, index) => (
                    <div class="pt-fav-row">
                      <div class="pt-fav-main">
                        <input
                          class="pt-search pt-fav-name-input"
                          value={fav.name}
                          spellcheck={false}
                          onBlur={(event) => renameFavorite(fav.id, event.currentTarget.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") renameFavorite(fav.id, event.currentTarget.value)
                          }}
                        />
                        <span class="pt-fav-path" title={fav.path}>
                          {fav.path}
                        </span>
                      </div>
                      <div class="pt-fav-actions">
                        <ui.Tooltip value={ctx.t("fav.up")}>
                          <ui.IconButton
                            icon="arrow-up"
                            label={ctx.t("fav.up")}
                            size="small"
                            disabled={index() === 0}
                            onClick={() => moveFavorite(fav.id, -1)}
                          />
                        </ui.Tooltip>
                        <ui.Tooltip value={ctx.t("fav.down")}>
                          <ui.IconButton
                            icon="chevron-down"
                            label={ctx.t("fav.down")}
                            size="small"
                            disabled={index() === favorites().length - 1}
                            onClick={() => moveFavorite(fav.id, 1)}
                          />
                        </ui.Tooltip>
                        <ui.Tooltip value={ctx.t("fav.remove")}>
                          <ui.IconButton
                            icon="xmark-small"
                            label={ctx.t("fav.remove")}
                            size="small"
                            onClick={() => removeFavorite(fav.id)}
                          />
                        </ui.Tooltip>
                      </div>
                    </div>
                  )}
                </For>
              </Show>
            </div>
            <div class="pt-fav-foot">
              <input
                class="pt-search"
                placeholder={ctx.t("fav.pathPlaceholder")}
                value={newFavPath()}
                onInput={(event) => setNewFavPath((event.currentTarget as HTMLInputElement).value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void submitNewFavorite()
                }}
                spellcheck={false}
              />
              <input
                class="pt-search pt-fav-name-input"
                placeholder={ctx.t("fav.namePlaceholder")}
                value={newFavName()}
                onInput={(event) => setNewFavName((event.currentTarget as HTMLInputElement).value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void submitNewFavorite()
                }}
                spellcheck={false}
              />
              <ui.Button size="small" onClick={() => void submitNewFavorite()}>
                {ctx.t("fav.add")}
              </ui.Button>
              <Show when={computerPath()}>
                <ui.Button size="small" onClick={() => void addFavorite(computerPath())}>
                  {ctx.t("fav.addCurrent")}
                </ui.Button>
              </Show>
              <Show when={favFormError()}>
                {(message) => <span class="pt-fav-error">{message()}</span>}
              </Show>
            </div>
          </div>
        </div>
      </Show>
    </div>
  )
}
