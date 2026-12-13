import { Show, createSignal, onCleanup, onMount } from "solid-js"

const FOCUS_EVENT = "opencode-explorer:focus"
import { usePlugin, type SessionRef } from "@opencode/plugin/gui"
import { createPane, type PaneStore } from "./paneState.js"
import { Pane } from "./pane.js"
import { QuickView } from "./quickview.js"
import { opCopy, opDelete, opMkdir, opMove, opRename, opProperties, opDiff } from "./ops.js"
import { ContextMenu, type MenuEntry } from "./contextmenu.js"
import { HelpOverlay } from "./help.js"
import { viewerTabId } from "./paths.js"
import { Explorer } from "../rpc.js"
import type { definition } from "./definition.js"
import type { FsEntry } from "../rpc.js"

const TYPE_AHEAD_MS = 500

/** Actions the pane toolbar and context menu trigger. */
export interface PaneActions {
  mkdir: () => void
  copy: () => void
  move: () => void
  remove: () => void
  edit: () => void
  quickView: () => void
  refresh: () => void
  toggleHidden: () => void
  help: () => void
  copyPath: (text: string) => void
}

/** Dual-pane file manager, Total Commander / Midnight Commander style. */
export function ManagerView(props: { session: SessionRef & { directory: string } }) {
  const ctx = usePlugin<typeof definition>()

  // The RPC client is typed per contract; keep a small dynamic helper for the pane store.
  const call = async (method: string, input: Record<string, unknown>): Promise<unknown> => {
    const client = ctx.client.rpc(Explorer) as unknown as Record<string, (input: unknown) => Promise<unknown>>
    return client[method](input)
  }

  const showHidden = () => ctx.stores.prefs.value.showHidden

  // Persistence hooks: sort spec, filter history and cursor name per side.
  const prefs = ctx.stores.prefs
  const saved = {
    sort: (side: "left" | "right") => {
      const raw = prefs.value.paneSort[side]
      const match = /^(\w+):(-?1)$/.exec(raw ?? "")
      if (!match) return undefined
      const col = match[1]
      if (col === "name" || col === "size" || col === "date") {
        return { col: col as "name" | "size" | "date", dir: (match[2] === "-1" ? -1 : 1) as 1 | -1 }
      }
      return undefined
    },
    saveSort: (side: "left" | "right", col: "name" | "size" | "date", dir: 1 | -1) =>
      prefs.update((draft) => {
        draft.paneSort[side] = `${col}:${dir}`
      }),
    filterHistory: (side: "left" | "right") => Array.from(prefs.value.paneFilterHistory[side] ?? []),
    saveFilterHistory: (side: "left" | "right", list: string[]) =>
      prefs.update((draft) => {
        draft.paneFilterHistory[side] = list
      }),
    cursorName: (side: "left" | "right") => prefs.value.paneCursor[side],
    saveCursorName: (side: "left" | "right", name: string) =>
      prefs.update((draft) => {
        draft.paneCursor[side] = name
      }),
    lastPath: (side: "left" | "right") => prefs.value.lastPaths[side],
    saveLastPath: (side: "left" | "right", path: string) =>
      prefs.update((draft) => {
        draft.lastPaths[side] = path
      }),
  }

  const left = createPane("left", { showHidden, saved, rpc: (method, input) => call(method, input) as Promise<never> })
  const right = createPane("right", { showHidden, saved, rpc: (method, input) => call(method, input) as Promise<never> })

  const [active, setActive] = createSignal<"left" | "right">("left")
  const [quickView, setQuickView] = createSignal(false)
  const [typeAhead, setTypeAhead] = createSignal("")
  const [ratio, setRatio] = createSignal(0.5)
  const [clip, setClip] = createSignal<{ mode: "copy" | "move"; paths: string[] } | undefined>(undefined)
  const [menu, setMenu] = createSignal<{ x: number; y: number; targets: FsEntry[] } | undefined>(undefined)
  const [helpOpen, setHelpOpen] = createSignal(false)
  let typeAheadTimer: ReturnType<typeof setTimeout> | undefined

  const current = (): PaneStore => (active() === "left" ? left : right)
  const other = (): PaneStore => (active() === "left" ? right : left)
  const deps = () => ({ ctx, active: current(), other: other() })
  const openHelp = () => setHelpOpen(true)

  let container: HTMLDivElement | undefined

  const focus = () => container?.focus()

  onMount(() => {
    void left.load(saved.lastPath("left") ?? props.session.directory)
    void right.load(saved.lastPath("right") ?? props.session.directory)
    focus()
    window.addEventListener(FOCUS_EVENT, focus)
    container?.addEventListener("contextmenu", onContextCapture, true)
    window.addEventListener("opencode-explorer:help", openHelp)
  })
  onCleanup(() => {
    clearTimeout(typeAheadTimer)
    window.removeEventListener(FOCUS_EVENT, focus)
    container?.removeEventListener("contextmenu", onContextCapture, true)
    window.removeEventListener("opencode-explorer:help", openHelp)
  })

  const typeAheadPush = (char: string) => {
    clearTimeout(typeAheadTimer)
    const next = typeAhead() + char
    setTypeAhead(next)
    const list = current().entries()
    const from = (current().cursor() + 1) % Math.max(list.length, 1)
    for (let step = 0; step < list.length; step += 1) {
      const index = (from + step) % list.length
      const entry = list[index]
      if (entry && entry.name.toLowerCase().startsWith(next.toLowerCase())) {
        current().setCursor(index)
        break
      }
    }
    typeAheadTimer = setTimeout(() => setTypeAhead(""), TYPE_AHEAD_MS)
  }

  const openEntry = (entry: FsEntry) => {
    if (entry.type === "directory") {
      void current().cd(entry)
      return
    }
    ctx.layout.open(`${ctx.id}:${viewerTabId(entry.path)}`, props.session, {
      tab: "select",
      background: true,
    })
  }

  const editEntry = (entry: FsEntry) => {
    ctx.layout.open(`${ctx.id}:${viewerTabId(entry.path, true)}`, props.session, {
      tab: "select",
      background: true,
    })
  }

  // --- Internal clipboard and paste --------------------------------------------

  const clipSet = (mode: "copy" | "move") => {
    const paths = current().selectedEntries().map((entry) => entry.path)
    if (paths.length === 0) return
    setClip({ mode, paths })
    if (mode === "move") current().clearSelection()
  }

  const paste = async () => {
    const buffer = clip()
    const destDir = current().path()
    if (!buffer || !destDir) return
    const result = (await call(buffer.mode === "move" ? "fsMove" : "fsCopy", {
      sources: buffer.paths,
      destDir,
    })) as { results: { path: string; ok: boolean; error?: string }[] }
    for (const item of result.results) {
      if (!item.ok) ctx.toast.show({ title: ctx.t("op.failed", { path: item.path, error: item.error ?? "" }), variant: "error" })
    }
    await Promise.all([left.load(), right.load()])
  }

  // --- Context menu -------------------------------------------------------------

  const openContextMenu = (event: MouseEvent, entry: FsEntry | undefined) => {
    const store = current()
    const selected = store.selectedEntries()
    const targets = entry && !store.selected().has(entry.path) ? [entry] : selected
    if (entry) store.setCursor(store.entries().indexOf(entry))
    setMenu({ x: event.clientX, y: event.clientY, targets })
  }

  // Capture phase: the app's own contextmenu handler would otherwise win the
  // bubble phase and show its menu instead of ours.
  const onContextCapture = (event: Event) => {
    const mouse = event as MouseEvent
    if (mouse.button !== 2) return
    mouse.preventDefault()
    mouse.stopPropagation()
    const target = (mouse.target as HTMLElement | null)?.closest?.(".exp-row") as HTMLElement | null
    const paneEl = target?.closest(".exp-pane") as HTMLElement | null
    const side = paneEl?.getAttribute("data-side") === "right" ? "right" : "left"
    setActive(side)
    const store = side === "right" ? right : left
    const entry = target ? store.entries()[Array.from(paneEl!.querySelectorAll(".exp-row")).indexOf(target)] : undefined
    openContextMenu(mouse, entry)
  }

  const menuEntries = (): MenuEntry[] => {
    const state = menu()
    if (!state) return []
    const { targets } = state
    const store = current()
    const one = targets.length === 1 ? targets[0] : undefined
    if (targets.length === 0) {
      return [
        { label: ctx.t("menu.paste"), hint: "Ctrl+V", disabled: !clip(), run: () => void paste() },
        { separator: true },
        { label: ctx.t("menu.mkdir"), hint: "F7", run: () => void opMkdir(deps()) },
      ]
    }
    return [
      { label: ctx.t("menu.open"), hint: "Enter", run: () => targets.forEach((entry) => openEntry(entry)) },
      {
        label: ctx.t("menu.edit"),
        hint: "F4",
        disabled: !one || one.type !== "file",
        run: () => one && editEntry(one),
      },
      { label: ctx.t("menu.quickview"), hint: "F3", run: () => setQuickView(true) },
      { separator: true },
      { label: ctx.t("menu.copy"), hint: "Ctrl+C", run: () => clipSet("copy") },
      { label: ctx.t("menu.cut"), hint: "Ctrl+X", run: () => clipSet("move") },
      { label: ctx.t("menu.paste"), hint: "Ctrl+V", disabled: !clip(), run: () => void paste() },
      { separator: true },
      { label: ctx.t("menu.copyPath"), disabled: !one, run: () => one && actions.copyPath(one.path) },
      { label: ctx.t("menu.copyName"), disabled: !one, run: () => one && actions.copyPath(one.name) },
      {
        label: ctx.t("menu.copyRelPath"),
        disabled: !one,
        run: () => {
          const dir = store.path()
          if (!one || !dir) return
          const dirN = dir.split("\\").join("/")
          const pathN = one.path.split("\\").join("/")
          const relative = pathN.startsWith(dirN) ? pathN.slice(dirN.length).replace(/^[\\/]+/, "") : one.path
          actions.copyPath(relative)
        },
      },
      {
        label: ctx.t("menu.rename"),
        hint: "F2",
        disabled: !one,
        run: () => void opRename({ ctx, active: store, other: other() }),
      },
      { label: ctx.t("menu.delete"), hint: "F8", danger: true, run: () => void opDelete(deps()) },
      { label: ctx.t("menu.properties"), run: () => one && void opProperties(ctx, one) },
      { label: ctx.t("menu.diff"), disabled: !one, run: () => one && void opDiff(ctx, one) },
      { separator: true },
      {
        label: ctx.t("menu.shellOpen"),
        disabled: !one,
        run: () =>
          one &&
          void call("shellOpen", { path: one.path }).then((result) => {
            const { ok, error } = result as { ok: boolean; error?: string }
            if (!ok) ctx.toast.show({ title: error ?? "", variant: "error" })
          }),
      },
      {
        label: ctx.t("menu.explorer"),
        disabled: !one,
        run: () =>
          one &&
          void call("showInExplorer", { path: one.path }).then((result) => {
            const { ok, error } = result as { ok: boolean; error?: string }
            if (!ok) ctx.toast.show({ title: error ?? "", variant: "error" })
          }),
      },
    ]
  }

  // --- Pane splitter -------------------------------------------------------------

  const startSplit = (event: MouseEvent) => {
    event.preventDefault()
    const width = container?.getBoundingClientRect().width ?? 800
    const startRatio = ratio()
    const startX = event.clientX
    const onMove = (move: MouseEvent) => {
      const next = startRatio + (move.clientX - startX) / width
      setRatio(Math.min(0.8, Math.max(0.2, next)))
    }
    const onUp = () => {
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
    }
    window.addEventListener("mousemove", onMove)
    window.addEventListener("mouseup", onUp)
  }

  // --- Actions -------------------------------------------------------------------

  const actions: PaneActions = {
    mkdir: () => void opMkdir(deps()),
    copy: () => void opCopy(deps()),
    move: () => void opMove(deps()),
    remove: () => void opDelete(deps()),
    edit: () => {
      const entry = current().cursorEntry()
      if (entry && entry.type === "file") editEntry(entry)
    },
    quickView: () => setQuickView((value) => !value),
    refresh: () => {
      void left.load()
      void right.load()
    },
    toggleHidden: () => ctx.stores.prefs.update((draft) => {
      draft.showHidden = !draft.showHidden
    }),
    help: () => setHelpOpen(true),
    copyPath: (text: string) => {
      void navigator.clipboard
        .writeText(text)
        .then(() => ctx.toast.show({ title: ctx.t("edit.copied") }))
        .catch(() => ctx.toast.show({ title: ctx.t("edit.copyFailed"), variant: "error" }))
    },
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null
    const inFilter = target?.classList.contains("exp-filter")
    const store = current()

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
      setActive(active() === "left" ? "right" : "left")
      return
    }

    // Cursor movement.
    if (key === "ArrowUp" && !alt) {
      event.preventDefault()
      store.moveCursor(-1)
      return
    }
    if (key === "ArrowDown" && !alt) {
      event.preventDefault()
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
      const entry = store.cursorEntry()
      if (entry) openEntry(entry)
      return
    }
    if (key === "Backspace") {
      event.preventDefault()
      store.up()
      return
    }
    if (alt && (key === "ArrowLeft" || key === "ArrowRight")) {
      event.preventDefault()
      if (key === "ArrowLeft") store.back()
      else store.forward()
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
      const input = container?.querySelector(".exp-pane.active .exp-filter") as HTMLInputElement | null
      input?.focus()
      return
    }

    // Internal clipboard.
    if (ctrl && (key === "c" || key === "C")) {
      event.preventDefault()
      clipSet("copy")
      return
    }
    if (ctrl && (key === "x" || key === "X")) {
      event.preventDefault()
      clipSet("move")
      return
    }
    if (ctrl && (key === "v" || key === "V")) {
      event.preventDefault()
      void paste()
      return
    }

    // File operations.
    if (key === "F1") {
      event.preventDefault()
      setHelpOpen((value) => !value)
      return
    }
    if (key === "F2") {
      event.preventDefault()
      void opRename(deps())
      return
    }
    if (key === "F4") {
      event.preventDefault()
      actions.edit()
      return
    }
    if (key === "F5") {
      event.preventDefault()
      void opCopy(deps())
      return
    }
    if (key === "F6") {
      event.preventDefault()
      void opMove(deps())
      return
    }
    if (key === "F7") {
      event.preventDefault()
      void opMkdir(deps())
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
    if (ctrl && (key === "d" || key === "D")) {
      event.preventDefault()
      const dir = store.path()
      if (!dir) return
      ctx.stores.prefs.update((draft) => {
        const favorites = draft.favorites.filter((favorite) => favorite.path !== dir)
        favorites.unshift({ id: dir, name: dir.split(/[\\/]/).pop() ?? dir, path: dir })
        draft.favorites = favorites.slice(0, 20)
      })
      ctx.toast.show({ title: ctx.t("toast.bookmarked", { path: dir }) })
      return
    }
    if ((key === "Delete" || key === "F8") && event.shiftKey) {
      event.preventDefault()
      void opDelete(deps(), true)
      return
    }
    if (key === "F8" || key === "Delete") {
      event.preventDefault()
      void opDelete(deps())
      return
    }
    if (key === "F3") {
      event.preventDefault()
      setQuickView((value) => !value)
      return
    }

    // Type-ahead by name.
    if (key.length === 1 && !ctrl && !alt) {
      typeAheadPush(key)
    }
  }

  return (
    <div class="exp-manager-wrap">
      <div
        ref={container}
        class="exp-manager"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onMouseDown={() => focus()}
      >
        <div class="exp-pane-wrap" style={{ flex: `${ratio()} 1 0` }}>
          <Pane
            store={left}
            active={active() === "left"}
            onActivate={() => setActive("left")}
            onOpenEntry={openEntry}
            actions={actions}
            />
        </div>
        <div class="exp-splitter" onMouseDown={startSplit} title={ctx.t("tool.splitter")} />
        <div class="exp-pane-wrap" style={{ flex: `${1 - ratio()} 1 0` }}>
          <Pane
            store={right}
            active={active() === "right"}
            onActivate={() => setActive("right")}
            onOpenEntry={openEntry}
            actions={actions}
            />
        </div>
      </div>
      <QuickView entry={current().cursorEntry} open={quickView} />
      <Show when={helpOpen()}>
        <HelpOverlay onClose={() => setHelpOpen(false)} />
      </Show>
      <Show when={menu()}>
        {(state) => (
          <ContextMenu x={state().x} y={state().y} entries={menuEntries} onClose={() => setMenu(undefined)} />
        )}
      </Show>
    </div>
  )
}
