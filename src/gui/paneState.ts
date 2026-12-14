import { createSignal, type Accessor } from "solid-js"
import { Explorer } from "../rpc.js"
import type { FsDetailsEntry, FsEntry, FsListResult, GitStatusResult } from "../rpc.js"
import { normPath } from "./paths.js"

export type PaneSide = "left" | "right"

/** How many entries get their details (size/date) loaded after a listing. */
const DETAILS_LIMIT = 1000

export interface PaneStore {
  side: PaneSide
  path: Accessor<string>
  /** Listing mode of the pane ("flat" or "tree"). */
  mode: Accessor<"flat" | "tree">
  /** Entries after the hidden filter and the quick filter, sorted. */
  entries: Accessor<FsEntry[]>
  parent: Accessor<string>
  home: Accessor<string>
  cursor: Accessor<number>
  /** True when the keyboard focus is on the ".." up-row (cursor above index 0). */
  upFocused: Accessor<boolean>
  setUpFocused(value: boolean): void
  selected: Accessor<ReadonlySet<string>>
  filter: Accessor<string>
  loading: Accessor<boolean>
  error: Accessor<string | undefined>
  details: Accessor<ReadonlyMap<string, FsDetailsEntry>>
  canBack: Accessor<boolean>
  canForward: Accessor<boolean>
  /** True while showing the drive list (path ""). */
  atDrives: Accessor<boolean>
  /** True when the listing was cut at the entry limit. */
  truncated: Accessor<boolean>
  /** Git status of the current directory's repository, keyed by absolute path. */
  git: Accessor<ReadonlyMap<string, string>>
  gitStatusOf(path: string): string | undefined
  /** Free/total bytes of the current filesystem, when available. */
  disk(): { free: number; total: number } | undefined
  load(target?: string, options?: { history?: boolean }): Promise<void>
  cd(entry: FsEntry): Promise<void>
  up(): Promise<void>
  goHome(): Promise<void>
  back(): Promise<void>
  forward(): Promise<void>
  setCursor(index: number): void
  moveCursor(delta: number): void
  pageUp(): void
  pageDown(): void
  goTop(): void
  goBottom(): void
  toggleSelect(index: number): void
  rangeSelect(index: number): void
  /** Shift+arrow: select the contiguous range moved into, and move the cursor. */
  extend(delta: number): void
  selectAll(): void
  clearSelection(): void
  setFilter(text: string): void
  /** Glob mode of the quick filter ("*.tsx" matches by pattern, not substring). */
  filterGlob(): boolean
  setFilterGlob(value: boolean): void
  /** Column the listing is sorted by, and its direction. */
  sortColumn(): "name" | "size" | "date"
  sortDirection(): 1 | -1
  setSort(column: "name" | "size" | "date"): void
  /** Cycles the quick-filter history; returns the new value. */
  cycleFilter(step: number): string | undefined
  rememberFilter(value: string): void
  /** Width of the name column in px; undefined means auto. */
  nameWidth(): number | undefined
  setNameWidth(width: number): void
  /** Width of the size column in px; undefined means auto. */
  sizeWidth(): number | undefined
  setSizeWidth(width: number): void
  /** Tree mode: directories whose subtree is hidden. */
  collapsed: Accessor<ReadonlySet<string>>
  toggleCollapse(path: string): void
  /** Entries before the quick filter (after hidden), for "X of Y" counts. */
  visibleCount(): number
  /** Navigation history (newest first for display). */
  historyList(): string[]
  removeHistory(path: string): void
  /** Drive list for the path-bar combobox (Windows) or roots. */
  fetchDrives(): Promise<FsEntry[]>
  cursorEntry(): FsEntry | undefined
  selectedEntries(): FsEntry[]
}

/** Formats bytes the Total Commander way (1.234,56 KB style is locale-dependent; keep it simple). */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function formatDate(mtimeMs: number): string {
  if (!mtimeMs) return ""
  const date = new Date(mtimeMs)
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Compiles a shell glob ("*.tsx", "test?.txt") into a case-insensitive regex. */
export function globToRegex(glob: string): RegExp {
  const body = glob
    .split("")
    .map((char) => (char === "*" ? ".*" : char === "?" ? "." : /[.+^${}()|[\]\\]/.test(char) ? `\\${char}` : char))
    .join("")
  return new RegExp(`^${body}$`, "i")
}

interface LoadContext {
  showHidden: () => boolean
  /** Listing mode: "flat" (fsList) or "tree" (fsTree, indented). Defaults to flat. */
  mode?: () => "flat" | "tree"
  /** Called after every successful load with the new path (synced panes). */
  onLoaded?: (path: string) => void
  rpc: <T>(method: string, input: Record<string, unknown>) => Promise<T>
  /** Optional persistence hooks (sort, filter history, cursor name) per side. */
  saved?: {
    sort(side: PaneSide): { col: "name" | "size" | "date"; dir: 1 | -1 } | undefined
    saveSort(side: PaneSide, col: "name" | "size" | "date", dir: 1 | -1): void
    filterHistory(side: PaneSide): string[]
    saveFilterHistory(side: PaneSide, list: string[]): void
    cursorName(side: PaneSide): string | undefined
    saveCursorName(side: PaneSide, name: string): void
    lastPath(side: PaneSide): string | undefined
    saveLastPath(side: PaneSide, path: string): void
  }
}

/**
 * Creates the reactive state of one pane: current path, listing, cursor,
 * selection, quick filter, history and detail columns.
 */
export function createPane(side: PaneSide, context: LoadContext): PaneStore {
  const [path, setPath] = createSignal(context.saved?.lastPath?.(side) ?? "")
  const [rawEntries, setRawEntries] = createSignal<FsEntry[]>([])
  const [parent, setParent] = createSignal("")
  const [home, setHome] = createSignal("")
  const [cursor, setCursor] = createSignal(0)
  const [upFocused, setUpFocused] = createSignal(false)
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set())
  const [filter, setFilter] = createSignal("")
  const [filterGlob, setFilterGlob] = createSignal(false)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [details, setDetails] = createSignal<ReadonlyMap<string, FsDetailsEntry>>(new Map())
  const [history, setHistory] = createSignal<string[]>([])
  const [historyIndex, setHistoryIndex] = createSignal(-1)
  const [git, setGit] = createSignal<ReadonlyMap<string, string>>(new Map())
  const savedSort = context.saved?.sort?.(side)
  const [sortCol, setSortCol] = createSignal<"name" | "size" | "date">(savedSort?.col ?? "name")
  const [sortDir, setSortDir] = createSignal<1 | -1>(savedSort?.dir ?? 1)
  const [filterHistory, setFilterHistory] = createSignal<string[]>(context.saved?.filterHistory?.(side) ?? [])
  const [disk, setDisk] = createSignal<{ free: number; total: number } | undefined>(undefined)
  const [nameWidthPx, setNameWidthPx] = createSignal<number | undefined>(undefined)
  const [sizeWidthPx, setSizeWidthPx] = createSignal<number | undefined>(undefined)
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set())
  const [truncated, setTruncated] = createSignal(false)

  // Plain derived reads (not memos): they stay correct under every solid-js
  // build and the lists are small enough to filter per render.
  const visible = () => {
    const hidden = context.showHidden()
    return rawEntries().filter((entry) => hidden || !entry.hidden)
  }

  const setSort = (column: "name" | "size" | "date") => {
    let dir: 1 | -1
    if (sortCol() === column) dir = sortDir() === 1 ? -1 : 1
    else {
      setSortCol(column)
      dir = 1
    }
    setSortDir(dir)
    context.saved?.saveSort?.(side, column, dir)
  }

  const entries = () => {
    const text = filter().trim()
    let list = visible()
    if (text) {
      if (filterGlob()) {
        const regex = globToRegex(text)
        list = list.filter((entry) => regex.test(entry.name))
      } else {
        list = list.filter((entry) => entry.name.toLowerCase().includes(text.toLowerCase()))
      }
    }
    // Tree mode keeps the server's breadth-first order and indentation,
    // hiding the subtrees of collapsed directories.
    if ((context.mode?.() ?? "flat") === "tree") {
      const hidden = collapsed()
      if (hidden.size === 0) return list
      const out: FsEntry[] = []
      let skipPrefix: string | undefined
      for (const entry of list) {
        if (skipPrefix && entry.path.startsWith(skipPrefix)) continue
        skipPrefix = undefined
        if (entry.type === "directory" && hidden.has(entry.path)) {
          skipPrefix = `${entry.path}${entry.path.includes("\\") ? "\\" : "/"}`
        }
        out.push(entry)
      }
      return out
    }
    const dir = sortDir()
    const column = sortCol()
    return [...list].sort((a, b) => {
      if (a.type !== b.type) return a.type === "directory" ? -1 : 1
      if (column === "name") return dir * a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
      const detailA = details().get(a.path)
      const detailB = details().get(b.path)
      const valueA = column === "size" ? (detailA?.size ?? -1) : (detailA?.mtimeMs ?? 0)
      const valueB = column === "size" ? (detailB?.size ?? -1) : (detailB?.mtimeMs ?? 0)
      return dir * (valueA - valueB)
    })
  }

  /** Cycles the quick-filter history (ArrowUp/ArrowDown in the filter box). */
  const cycleFilter = (step: number): string | undefined => {
    const history = filterHistory()
    if (history.length === 0) return undefined
    const current = filter()
    const index = history.indexOf(current)
    const next = index === -1 ? (step > 0 ? 0 : history.length - 1) : (index + step + history.length) % history.length
    const value = history[next]
    setFilter(value)
    return value
  }

  const rememberFilter = (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return
    const history = filterHistory().filter((entry) => entry !== trimmed)
    history.push(trimmed)
    const kept = history.slice(-10)
    setFilterHistory(kept)
    context.saved?.saveFilterHistory?.(side, kept)
  }

  const setNameWidth = (width: number) => setNameWidthPx(Math.min(480, Math.max(80, Math.round(width))))
  const setSizeWidth = (width: number) => setSizeWidthPx(Math.min(240, Math.max(40, Math.round(width))))

  const toggleCollapse = (path: string) => {
    const next = new Set(collapsed())
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setCollapsed(next)
  }

  const visibleCount = () => visible().length

  const atDrives = () => path() === ""

  const clampCursor = (index: number, length: number) => Math.min(Math.max(index, 0), Math.max(length - 1, 0))

  // fsList yields native separators (backslashes on Windows) while gitStatus
  // yields slash paths; normalize both sides so the markers match.


  const loadGit = async (target: string) => {
    if (!target) {
      setGit(new Map())
      return
    }
    try {
      const result = await context.rpc<GitStatusResult>("gitStatus", { directory: target })
      setGit(new Map(result.changes.map((change) => [normPath(change.path), change.status])))
    } catch {
      setGit(new Map())
    }
  }

  const loadDetails = async (list: FsEntry[]) => {
    const targets = list.slice(0, DETAILS_LIMIT).map((entry) => entry.path)
    if (targets.length === 0) {
      setDetails(new Map())
      return
    }
    try {
      const result = await context.rpc<{ entries: FsDetailsEntry[] }>("fsDetails", { paths: targets })
      setDetails(new Map(result.entries.map((entry) => [entry.path, entry])))
    } catch {
      setDetails(new Map())
    }
  }

  const load = async (target?: string, options?: { history?: boolean }) => {
    const next = target ?? path()
    setLoading(true)
    setError(undefined)
    try {
      const result =
        (context.mode?.() ?? "flat") === "tree"
          ? await context.rpc<FsListResult>("fsTree", { path: next, depth: 3 })
          : await context.rpc<FsListResult>("fsList", { path: next })
      setPath(next)
      if (next) context.saved?.saveLastPath?.(side, next)
      setRawEntries(result.entries)
      setParent(result.parent)
      setHome(result.home)
      setError(result.error)
      setTruncated(result.truncated === true)
      // Restore the cursor by entry name when the pane remembers it.
      const remembered = context.saved?.cursorName?.(side)
      const restored = remembered ? result.entries.findIndex((entry) => entry.name === remembered) : -1
      setCursor(restored >= 0 ? restored : 0)
      setSelected(new Set<string>())
      setUpFocused(false)
      setFilter("")
      if (options?.history !== false) {
        // Drop duplicates so the history list stays unique.
        const stack = history().slice(0, historyIndex() + 1).filter((p) => p !== next)
        stack.push(next)
        setHistory(stack)
        setHistoryIndex(stack.length - 1)
      }
      void loadDetails(result.entries)
      void loadGit(next)
      if (next) {
        void context.rpc<{ free: number; total: number }>("diskFree", { path: next }).then(setDisk).catch(() => setDisk(undefined))
      } else {
        setDisk(undefined)
      }
      context.onLoaded?.(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const cd = (entry: FsEntry) => {
    if (entry.type !== "directory") return Promise.resolve()
    return load(entry.path)
  }

  const up = () => load(parent())

  const goHome = () => load(home())

  const back = () => {
    const index = historyIndex()
    if (index <= 0) return Promise.resolve()
    setHistoryIndex(index - 1)
    return load(history()[index - 1], { history: false })
  }

  const forward = () => {
    const index = historyIndex()
    if (index >= history().length - 1) return Promise.resolve()
    setHistoryIndex(index + 1)
    return load(history()[index + 1], { history: false })
  }

  /** Removes a path from the navigation history. */
  const removeHistory = (path: string) => {
    const next = history().filter((p) => p !== path)
    setHistory(next)
    setHistoryIndex((idx) => Math.min(idx, next.length - 1))
  }

  const setCursorSafe = (index: number) => {
    const next = clampCursor(index, entries().length)
    setCursor(next)
    setUpFocused(false)
    const name = entries()[next]?.name
    if (name) context.saved?.saveCursorName?.(side, name)
  }

  const moveCursor = (delta: number) => setCursorSafe(cursor() + delta)

  const pageUp = () => moveCursor(-10)
  const pageDown = () => moveCursor(10)
  const goTop = () => setCursorSafe(0)
  const goBottom = () => setCursorSafe(entries().length - 1)

  const toggleSelect = (index: number) => {
    const entry = entries()[index]
    if (!entry) return
    const next = new Set(selected())
    if (next.has(entry.path)) next.delete(entry.path)
    else next.add(entry.path)
    setSelected(next)
  }

  const rangeSelect = (index: number) => {
    const list = entries()
    const entry = list[index]
    if (!entry) return
    const from = Math.min(cursor(), index)
    const to = Math.max(cursor(), index)
    const next = new Set(selected())
    for (let i = from; i <= to; i += 1) {
      const item = list[i]
      if (item) next.add(item.path)
    }
    setSelected(next)
  }

  const extend = (delta: number) => {
    const list = entries()
    if (list.length === 0) return
    const next = clampCursor(cursor() + delta, list.length)
    const from = Math.min(cursor(), next)
    const to = Math.max(cursor(), next)
    const sel = new Set<string>()
    for (let i = from; i <= to; i += 1) {
      const item = list[i]
      if (item) sel.add(item.path)
    }
    setSelected(sel)
    setCursor(next)
    setUpFocused(false)
  }

  const selectAll = () => setSelected(new Set(entries().map((entry) => entry.path)))

  const clearSelection = () => setSelected(new Set<string>())

  const cursorEntry = () => entries()[cursor()]

  const selectedEntries = () => {
    const chosen = selected()
    if (chosen.size === 0) {
      const entry = cursorEntry()
      return entry ? [entry] : []
    }
    return entries().filter((entry) => chosen.has(entry.path))
  }

  return {
    side,
    path,
    mode: context.mode ?? (() => "flat" as const),
    entries,
    parent,
    home,
    cursor,
    upFocused,
    setUpFocused,
    selected,
    filter,
    loading,
    error,
    details,
    canBack: () => historyIndex() > 0,
    canForward: () => historyIndex() < history().length - 1,
    atDrives,
    truncated,
    git,
    gitStatusOf: (path: string) => git().get(normPath(path)),
    disk,
    load,
    cd,
    up,
    goHome,
    back,
    forward,
    setCursor: setCursorSafe,
    moveCursor,
    pageUp,
    pageDown,
    goTop,
    goBottom,
    toggleSelect,
    rangeSelect,
    extend,
    selectAll,
    clearSelection,
    setFilter,
    filterGlob,
    setFilterGlob,
    sortColumn: sortCol,
    sortDirection: sortDir,
    setSort,
    cycleFilter,
    rememberFilter,
    nameWidth: nameWidthPx,
    setNameWidth,
    sizeWidth: sizeWidthPx,
    setSizeWidth,
    collapsed,
    toggleCollapse,
    visibleCount,
    historyList: () => [...history()].reverse(),
    removeHistory,
    fetchDrives: async () => {
      const result = await context.rpc<FsListResult>("fsList", { path: "" })
      return result.entries
    },
    cursorEntry,
    selectedEntries,
  }
}
