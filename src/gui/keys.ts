import type { SetupContext } from "@opencode/plugin/gui"
import type { definition } from "./definition.js"
import type { PaneSide, PaneStore } from "./paneState.js"
import type { FsEntry } from "../rpc.js"
import type { OpsDeps } from "./ops.js"
import { opCopy, opDelete, opMkdir, opMove, opProperties, opRename } from "./ops.js"
import { showDirSize } from "./menu.js"
import { basenameOf } from "./paths.js"

/** Everything the manager's key handler needs. */
export interface KeyDeps {
  ctx: SetupContext<typeof definition>
  store: PaneStore
  ops: OpsDeps
  setActive: (side: PaneSide) => void
  togglePane: () => void
  swapPanes: () => void
  openEntry: (entry: FsEntry) => void
  editEntry: (entry: FsEntry) => void
  previewCursor: () => void
  clipSet: (mode: "copy" | "move") => void
  paste: () => void
  toggleHelp: () => void
  typeAhead: (char: string) => void
  focusFilter: () => void
  call: (method: string, input: Record<string, unknown>) => Promise<unknown>
}

/**
 * Manager-wide keyboard handler. Returns nothing; every branch that consumes
 * the key calls preventDefault itself.
 */
export function handleManagerKey(deps: KeyDeps, event: KeyboardEvent): void {
  const { ctx, store } = deps
  const target = event.target as HTMLElement | null
  const inFilter = target?.classList.contains("exp-filter")

  if (inFilter) {
    if (event.key === "Escape") {
      event.preventDefault()
      if (store.filter()) store.setFilter("")
      else target?.blur()
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      store.cycleFilter(-1)
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      store.cycleFilter(1)
      return
    }
    return
  }

  const key = event.key
  const ctrl = event.ctrlKey || event.metaKey
  const alt = event.altKey

  // Pane switching.
  if (key === "Tab") {
    event.preventDefault()
    deps.togglePane()
    return
  }
  if (ctrl && (key === "u" || key === "U")) {
    event.preventDefault()
    deps.swapPanes()
    return
  }

  // Cursor movement.
  if (key === "ArrowUp" && !alt) {
    event.preventDefault()
    if (event.shiftKey) {
      store.extend(-1)
      return
    }
    if (store.upFocused()) return
    if (store.cursor() === 0) {
      // Only climb to the ".." row when one exists (not at a drive root).
      if (store.path() !== "" && store.parent() !== "") store.setUpFocused(true)
      return
    }
    store.moveCursor(-1)
    return
  }
  if (key === "ArrowDown" && !alt) {
    event.preventDefault()
    if (event.shiftKey) {
      store.extend(1)
      return
    }
    if (store.upFocused()) {
      store.setUpFocused(false)
      store.setCursor(0)
      return
    }
    store.moveCursor(1)
    return
  }
  if (key === "PageUp") {
    event.preventDefault()
    store.pageUp()
    return
  }
  if (key === "PageDown") {
    event.preventDefault()
    store.pageDown()
    return
  }
  if (key === "Home" && !ctrl && !alt) {
    event.preventDefault()
    store.goTop()
    return
  }
  if (key === "End" && !ctrl) {
    event.preventDefault()
    store.goBottom()
    return
  }

  // Navigation.
  if (key === "Enter" && !alt) {
    event.preventDefault()
    if (store.upFocused()) {
      void store.up()
      return
    }
    const entry = store.cursorEntry()
    if (entry) deps.openEntry(entry)
    return
  }
  if (key === "Backspace") {
    event.preventDefault()
    void store.up()
    return
  }
  if (alt && (key === "ArrowLeft" || key === "ArrowRight")) {
    event.preventDefault()
    if (key === "ArrowLeft") void store.back()
    else void store.forward()
    return
  }

  // Tree expand/collapse on the cursor directory.
  if (store.mode() === "tree" && (key === "Add" || key === "Subtract")) {
    event.preventDefault()
    const entry = store.cursorEntry()
    if (entry && entry.type === "directory") store.toggleCollapse(entry.path)
    return
  }

  // Selection.
  if (key === " " || key === "Insert") {
    event.preventDefault()
    store.toggleSelect(store.cursor())
    store.moveCursor(1)
    return
  }
  if (ctrl && (key === "a" || key === "A")) {
    event.preventDefault()
    // Toggle: pressing again clears the selection.
    if (store.selected().size === store.entries().length && store.entries().length > 0) store.clearSelection()
    else store.selectAll()
    return
  }
  if (key === "Escape") {
    event.preventDefault()
    if (store.filter()) store.setFilter("")
    else store.clearSelection()
    return
  }

  // Focus the active pane's quick filter.
  if (ctrl && (key === "l" || key === "L")) {
    event.preventDefault()
    deps.focusFilter()
    return
  }

  // Internal clipboard.
  if (ctrl && (key === "c" || key === "C")) {
    event.preventDefault()
    deps.clipSet("copy")
    return
  }
  if (ctrl && (key === "x" || key === "X")) {
    event.preventDefault()
    deps.clipSet("move")
    return
  }
  if (ctrl && (key === "v" || key === "V")) {
    event.preventDefault()
    void deps.paste()
    return
  }

  // File operations.
  if (key === "F1") {
    event.preventDefault()
    deps.toggleHelp()
    return
  }
  if (key === "F2") {
    event.preventDefault()
    void opRename(deps.ops)
    return
  }
  if (key === "F4") {
    event.preventDefault()
    const entry = store.cursorEntry()
    if (entry && entry.type === "file") deps.editEntry(entry)
    return
  }
  if (key === "F5") {
    event.preventDefault()
    void opCopy(deps.ops)
    return
  }
  if (key === "F6") {
    event.preventDefault()
    void opMove(deps.ops)
    return
  }
  if (key === "F7") {
    event.preventDefault()
    void opMkdir(deps.ops)
    return
  }
  if (key === "F9") {
    event.preventDefault()
    ctx.stores.prefs.update((draft) => {
      draft.showHidden = !draft.showHidden
    })
    return
  }
  if (alt && key === "Enter") {
    event.preventDefault()
    const entry = store.cursorEntry()
    if (entry) void opProperties(ctx, entry)
    return
  }
  if (alt && (key === "s" || key === "S")) {
    event.preventDefault()
    const dir = store.path()
    if (dir) void showDirSize(ctx, deps.call, dir)
    return
  }
  if (alt && key === "ArrowUp") {
    event.preventDefault()
    void store.up()
    return
  }
  if (alt && key === "Home") {
    event.preventDefault()
    void store.goHome()
    return
  }
  if (ctrl && (key === "p" || key === "P")) {
    event.preventDefault()
    const entry = store.cursorEntry()
    if (entry && entry.type === "file") {
      ctx.stores.prefs.update((draft) => {
        const current = draft.pinnedFiles ?? []
        const pinned = current.filter((path) => path !== entry.path)
        draft.pinnedFiles = [entry.path, ...pinned].slice(0, 20)
      })
      ctx.toast.show({ title: ctx.t("toast.pinned", { path: entry.name }) })
    }
    return
  }
  if (ctrl && (key === "d" || key === "D")) {
    event.preventDefault()
    const dir = store.path()
    if (!dir) return
    ctx.stores.prefs.update((draft) => {
      const favorites = draft.favorites.filter((favorite) => favorite.path !== dir)
      favorites.unshift({ id: dir, name: basenameOf(dir), path: dir })
      draft.favorites = favorites.slice(0, 20)
    })
    ctx.toast.show({ title: ctx.t("toast.bookmarked", { path: dir }) })
    return
  }
  if ((key === "Delete" || key === "F8") && event.shiftKey) {
    event.preventDefault()
    void opDelete(deps.ops, true)
    return
  }
  if (key === "F8" || key === "Delete") {
    event.preventDefault()
    void opDelete(deps.ops)
    return
  }
  if (key === "F3") {
    event.preventDefault()
    deps.previewCursor()
    return
  }

  // Type-ahead by name.
  if (key.length === 1 && !ctrl && !alt) {
    deps.typeAhead(key)
  }
}