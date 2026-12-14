import { For, Show, createEffect, createSignal, onCleanup, onMount } from "solid-js"

const FOCUS_EVENT = "opencode-explorer:focus"
import { usePlugin, type SessionRef } from "@opencode/plugin/gui"
import { createPane, formatSize, type PaneStore } from "./paneState.js"
import { Pane } from "./pane.js"

import { opCopy, opDelete, opMkdir, opMove, opRename, opProperties, opDiff, transfer } from "./ops.js"
import { popUndo, recordUndo } from "./undolog.js"
import { ContextMenu, type MenuEntry } from "./contextmenu.js"
import { HelpOverlay } from "./help.js"
import { openRenameBatch } from "./rename.js"
import {
  ArchiveDialog,
  DuplicatesDialog,
  HotlistPanel,
  OpenWithDialog,
  PrefsIODialog,
  RecycleDialog,
  ReplaceDialog,
} from "./tools.js"
import { ChangelogDialog } from "./changelogdialog.js"

import { extensionOf, kindOf } from "./viewer/kind.js"
import { ViewerHost } from "./viewer/index.js"
import { viewerTabId } from "./paths.js"
import { Explorer } from "../rpc.js"
import { VERSION, type definition } from "./definition.js"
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
  dragStart: (paths: string[]) => void
  dragDrop: (ctrl: boolean, destDir?: string) => void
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

  // Synced panes: after the initial load, navigation on one side mirrors the other.
  let synced = false
  const mirror = (side: "left" | "right", next: string) => {
    if (!synced || !prefs.value.syncPanes) return
    const target = side === "left" ? right : left
    if (target.path() !== next) void target.load(next, { history: false })
  }
  const modeOf = (side: "left" | "right") => () => (prefs.value.paneMode?.[side] === "tree" ? "tree" : "flat") as "flat" | "tree"

  const left = createPane("left", { showHidden, mode: modeOf("left"), onLoaded: (p) => mirror("left", p), saved, rpc: (method, input) => call(method, input) as Promise<never> })
  const right = createPane("right", { showHidden, mode: modeOf("right"), onLoaded: (p) => mirror("right", p), saved, rpc: (method, input) => call(method, input) as Promise<never> })

  const [active, setActive] = createSignal<"left" | "right">("left")

  const [typeAhead, setTypeAhead] = createSignal("")
  const [ratio, setRatio] = createSignal(0.5)
  const [clip, setClip] = createSignal<{ mode: "copy" | "move"; paths: string[] } | undefined>(undefined)
  const [menu, setMenu] = createSignal<{ x: number; y: number; targets: FsEntry[] } | undefined>(undefined)
  const [helpOpen, setHelpOpen] = createSignal(false)
  const [updateAvailable, setUpdateAvailable] = createSignal(false)

  const [dragPaths, setDragPaths] = createSignal<string[] | undefined>(undefined)
  const [hotlist, setHotlist] = createSignal(false)
  let typeAheadTimer: ReturnType<typeof setTimeout> | undefined

  const current = (): PaneStore => (active() === "left" ? left : right)
  const other = (): PaneStore => (active() === "left" ? right : left)
  const deps = () => ({ ctx, active: current(), other: other() })
  const openHelp = () => setHelpOpen(true)

  /** Manual "check & update now" from the top bar. */
  const runUpdate = () => {
    void call("applyUpdate", {})
      .then((res) => {
        const r = res as { updated?: boolean }
        setUpdateAvailable(false)
        if (r.updated) ctx.toast.show({ title: ctx.t("toast.updated") })
        else ctx.toast.show({ title: ctx.t("update.upToDate") })
      })
      .catch(() => ctx.toast.show({ title: ctx.t("update.failed"), variant: "error" }))
  }

  // Keep the server auto-update flag in sync with the preference.
  createEffect(() => {
    void call("setAutoUpdate", { enabled: prefs.value.autoUpdate }).catch(() => undefined)
  })

  let container: HTMLDivElement | undefined

  const focus = () => container?.focus()

  let refreshTimer: ReturnType<typeof setInterval> | undefined
  let updateTimer: ReturnType<typeof setInterval> | undefined

  onMount(() => {
    void Promise.all([
      left.load(saved.lastPath("left") ?? props.session.directory),
      right.load(saved.lastPath("right") ?? props.session.directory),
    ]).then(() => {
      synced = true
    })
    // Restore the last preview in the bottom panel.
    const lastViewer = prefs.value.lastViewer
    if (lastViewer) setPreview(lastViewer)
    window.addEventListener("opencode-explorer:preview", onPreviewEvent)
    focus()
    window.addEventListener(FOCUS_EVENT, focus)
    container?.addEventListener("contextmenu", onContextCapture, true)
    window.addEventListener("opencode-explorer:help", openHelp)
    // Auto-refresh: reload both panes every few seconds while enabled.
    refreshTimer = setInterval(() => {
      if (!prefs.value.autoRefresh) return
      void left.load(undefined, { history: false })
      void right.load(undefined, { history: false })
    }, 5000)
    // Surface server-side auto-updates: toast when a pull just happened, and
    // keep the "new version" badge in sync.
    const pollUpdate = () => {
      void call("checkUpdate", {})
        .then((res) => {
          const r = res as { justUpdated?: boolean; behind?: number }
          setUpdateAvailable((r.behind ?? 0) > 0)
          if (r.justUpdated) ctx.toast.show({ title: ctx.t("toast.updated") })
        })
        .catch(() => undefined)
    }
    pollUpdate()
    updateTimer = setInterval(pollUpdate, 5 * 60 * 1000)
  })
  onCleanup(() => {
    clearTimeout(typeAheadTimer)
    clearInterval(refreshTimer)
    clearInterval(updateTimer)
    window.removeEventListener(FOCUS_EVENT, focus)
    container?.removeEventListener("contextmenu", onContextCapture, true)
    window.removeEventListener("opencode-explorer:help", openHelp)
    window.removeEventListener("opencode-explorer:preview", onPreviewEvent)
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

  const [preview, setPreview] = createSignal<string | undefined>(undefined)
  const [previewEdit, setPreviewEdit] = createSignal(false)

  const onPreviewEvent = (event: Event) => {
    const detail = (event as CustomEvent<{ path?: string; edit?: boolean }>).detail
    if (detail?.path) {
      setPreviewEdit(detail.edit === true)
      setPreview(detail.path)
    }
  }

  let previewEl: HTMLDivElement | undefined
  // Keep keyboard focus in the preview: the editor textarea when editing,
  // otherwise the panel so arrows scroll it.
  createEffect(() => {
    if (!preview()) return
    if (previewEdit()) previewEl?.querySelector("textarea")?.focus()
    else previewEl?.focus()
  })

  const onPreviewKey = (event: KeyboardEvent) => {
    const scroller = (event.currentTarget as HTMLElement).querySelector(".exp-viewer-scroll") as HTMLElement | null
    if (!scroller) return
    const step = 40
    if (event.key === "ArrowDown") {
      event.preventDefault()
      scroller.scrollTop += step
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      scroller.scrollTop -= step
    } else if (event.key === "PageDown") {
      event.preventDefault()
      scroller.scrollTop += scroller.clientHeight * 0.9
    } else if (event.key === "PageUp") {
      event.preventDefault()
      scroller.scrollTop -= scroller.clientHeight * 0.9
    } else if (event.key === "Home") {
      event.preventDefault()
      scroller.scrollTop = 0
    } else if (event.key === "End") {
      event.preventDefault()
      scroller.scrollTop = scroller.scrollHeight
    }
  }

  const openEntry = async (entry: FsEntry) => {
    if (entry.type === "directory") {
      void current().cd(entry)
      return
    }
    // Keep the cursor on the opened file so F4 edits the same one.
    const idx = current().entries().indexOf(entry)
    if (idx >= 0) current().setCursor(idx)
    // Text/Markdown preview in the bottom panel; everything non-text, very
    // large, or archives open in the "open file in viewer" panel.
    const kind = kindOf(entry.path)
    const textLike = kind === "text" || kind === "markdown"
    let big = false
    try {
      const st = (await ctx.client.rpc(Explorer).fsStat({ path: entry.path })) as { size?: number }
      big = (st.size ?? 0) > 2_000_000
    } catch {
      big = false
    }
    if (!textLike || big) {
      ctx.layout.open(`${ctx.id}:${viewerTabId(entry.path)}`, props.session, {
        tab: "select",
        background: true,
      })
      return
    }
    setPreviewEdit(false)
    setPreview(entry.path)
  }

  const editEntry = (entry: FsEntry) => {
    setPreviewEdit(true)
    setPreview(entry.path)
  }

  /** F3 / quick view: same as double-click, opens the cursor file in the preview. */
  const previewCursor = () => {
    const entry = current().cursorEntry()
    if (entry && entry.type === "file") {
      setPreviewEdit(false)
      setPreview(entry.path)
    }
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
    const gitStageRun = (stage: boolean) => () =>
      one &&
      void call("gitStage", { directory: store.path(), paths: [one.path], stage }).then((result) => {
        const { ok, error } = result as { ok: boolean; error?: string }
        if (!ok) ctx.toast.show({ title: error ?? "", variant: "error" })
        void left.load(undefined, { history: false })
      })
    return [
      { label: ctx.t("menu.open"), hint: "Enter", run: () => targets.forEach((entry) => openEntry(entry)) },
      { label: ctx.t("menu.edit"), hint: "F4", disabled: !one || one.type !== "file", run: () => one && editEntry(one) },
      { label: ctx.t("menu.quickview"), hint: "F3", run: () => previewCursor() },
      { separator: true },
      {
        label: ctx.t("menu.clipboard"),
        submenu: [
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
          { label: ctx.t("menu.copyNames"), run: () => actions.copyPath(store.selectedEntries().map((entry) => entry.name).join("\n")) },
        ],
      },
      {
        label: ctx.t("menu.fileGroup"),
        submenu: [
          { label: ctx.t("menu.rename"), hint: "F2", disabled: !one, run: () => void opRename({ ctx, active: store, other: other() }) },
          { label: ctx.t("menu.renameBatch"), run: () => openRenameBatch({ ctx, entries: targets, onDone: () => void Promise.all([left.load(), right.load()]) }) },
          { label: ctx.t("menu.delete"), hint: "F8", danger: true, run: () => void opDelete(deps()) },
          { label: ctx.t("menu.properties"), run: () => one && void opProperties(ctx, one) },
        ],
      },
      {
        label: ctx.t("menu.gitGroup"),
        submenu: [
          { label: ctx.t("menu.diff"), disabled: !one, run: () => one && void opDiff(ctx, one) },
          { label: ctx.t("menu.stage"), disabled: !one || !store.gitStatusOf(one.path), run: gitStageRun(true) },
          { label: ctx.t("menu.unstage"), disabled: !one || !store.gitStatusOf(one.path), run: gitStageRun(false) },
        ],
      },
      {
        label: ctx.t("menu.toolsGroup"),
        submenu: [
          {
            label: ctx.t("menu.dirSize"),
            disabled: !one || one.type !== "directory",
            run: () =>
              one &&
              void call("dirSize", { path: one.path }).then((result) => {
                const { size, files, error } = result as { size: number; files: number; error?: string }
                if (error) ctx.toast.show({ title: error, variant: "error" })
                else ctx.toast.show({ title: ctx.t("dirSize.result", { size: formatSize(size), files: String(files) }) })
              }),
          },
          { label: ctx.t("menu.openWith"), disabled: !one || one.type !== "file", run: () => one && ctx.dialogs.open((dialog) => <OpenWithDialog path={one.path} onClose={() => dialog.close()} />) },
          {
            label: ctx.t("menu.archiveList"),
            disabled: !one || !["zip", "tar", "gz", "tgz", "7z"].includes(extensionOf(one.path)),
            run: () => one && ctx.dialogs.open((dialog) => <ArchiveDialog path={one.path} destDir={store.path()} onClose={() => dialog.close()} />),
          },
          { separator: true },
          { label: ctx.t("menu.copyTo"), run: () => void promptTransfer("fsCopy") },
          { label: ctx.t("menu.moveTo"), run: () => void promptTransfer("fsMove") },
        ],
      },
      { separator: true },
      {
        label: ctx.t("menu.shellGroup"),
        submenu: [
          { label: ctx.t("menu.shellOpen"), disabled: !one, run: () => one && void call("shellOpen", { path: one.path }).then((result) => { const { ok, error } = result as { ok: boolean; error?: string }; if (!ok) ctx.toast.show({ title: error ?? "", variant: "error" }) }) },
          { label: ctx.t("menu.explorer"), disabled: !one, run: () => one && void call("showInExplorer", { path: one.path }).then((result) => { const { ok, error } = result as { ok: boolean; error?: string }; if (!ok) ctx.toast.show({ title: error ?? "", variant: "error" }) }) },
        ],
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

  const inArchive = (): boolean => /(^|[\\/])[^\\/]*\.(zip|rar)([\\/]|$)/i.test(current().path())
  const archiveOf = (): string => {
    const m = /^(.*\.(?:zip|rar))/i.exec(current().path())
    return m ? m[1] : ""
  }
  const innerOf = (archive: string, path: string): string => path.slice(archive.length + 1)

  const actions: PaneActions = {
    mkdir: () => void opMkdir(deps()),
    copy: () => {
      // Inside an archive, "copy" adds the other pane's selection into it.
      if (inArchive()) {
        const archive = archiveOf()
        const sources = other().selectedEntries().map((entry) => entry.path)
        if (sources.length === 0) return
        void Promise.all(sources.map((source) => call("archiveAdd", { archive, source }))).then(() => {
          void left.load(undefined, { history: false })
          void right.load(undefined, { history: false })
        })
        return
      }
      void opCopy(deps())
    },
    move: () => void opMove(deps()),
    remove: () => {
      // Inside an archive, delete removes the entries from the archive.
      if (inArchive()) {
        const archive = archiveOf()
        const targets = current().selectedEntries()
        if (targets.length === 0) return
        void Promise.all(targets.map((entry) => call("archiveRemove", { archive, inner: innerOf(archive, entry.path) }))).then(() => {
          void left.load(undefined, { history: false })
          void right.load(undefined, { history: false })
        })
        return
      }
      void opDelete(deps())
    },
    edit: () => {
      const entry = current().cursorEntry()
      if (entry && entry.type === "file") editEntry(entry)
    },
    quickView: () => previewCursor(),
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
    dragStart: (paths: string[]) => setDragPaths(paths),
    dragDrop: async (ctrl: boolean, dropDir?: string) => {
      const sources = dragPaths()
      setDragPaths(undefined)
      const destDir = dropDir ?? current().path()
      if (!sources || !destDir) return
      const result = (await call(ctrl ? "fsMove" : "fsCopy", { sources, destDir })) as {
        results: { path: string; ok: boolean; error?: string }[]
      }
      for (const item of result.results) {
        if (!item.ok) ctx.toast.show({ title: ctx.t("op.failed", { path: item.path, error: item.error ?? "" }), variant: "error" })
      }
      await Promise.all([left.load(), right.load()])
    },
  }

  // --- Undo, sync, auto-refresh and tool dialogs ---------------------------------

  const basenameOf = (value: string) => value.split(/[\\/]/).pop() ?? value
  const parentOf = (value: string) => value.split(/[\\/]/).slice(0, -1).join("\\")

  const undoLast = async () => {
    const op = popUndo()
    if (!op) {
      ctx.toast.show({ title: ctx.t("undo.none") })
      return
    }
    let label = ""
    if (op.kind === "copy") {
      label = op.destDir
      const dests = op.sources.map((source) => `${op.destDir}\\${basenameOf(source)}`)
      await call("fsDelete", { paths: dests })
    } else if (op.kind === "move") {
      label = op.destDir
      const byParent = new Map<string, string[]>()
      for (const source of op.sources) {
        const parent = parentOf(source)
        const list = byParent.get(parent) ?? []
        list.push(`${op.destDir}\\${basenameOf(source)}`)
        byParent.set(parent, list)
      }
      for (const [parent, sources] of byParent) await call("fsMove", { sources, destDir: parent })
    } else if (op.kind === "rename") {
      await call("fsRename", { path: op.to, newName: basenameOf(op.from) })
      label = op.from
    } else {
      await call("fsDelete", { paths: [op.path] })
      label = op.path
    }
    ctx.toast.show({ title: ctx.t("undo.done", { path: label }) })
    await Promise.all([left.load(), right.load()])
  }

  /** "Copy to… / Move to…": asks the destination folder, then transfers. */
  const promptTransfer = async (method: "fsCopy" | "fsMove") => {
    const targets = current().selectedEntries()
    if (targets.length === 0) return
    const destDir = await ctx.dialogs.prompt({
      title: ctx.t(method === "fsCopy" ? "menu.copyTo" : "menu.moveTo"),
      placeholder: current().path(),
    })
    if (!destDir) return
    const sources = targets.map((entry) => entry.path)
    const result = await transfer(deps(), method, sources, destDir)
    recordUndo({ kind: method === "fsCopy" ? "copy" : "move", sources, destDir })
    for (const item of result.results) {
      if (!item.ok) ctx.toast.show({ title: ctx.t("op.failed", { path: item.path, error: item.error ?? "" }), variant: "error" })
    }
    await Promise.all([left.load(), right.load()])
  }

  const toggleSync = () => ctx.stores.prefs.update((draft) => {
    draft.syncPanes = !draft.syncPanes
  })

  const toggleAutoRefresh = () => ctx.stores.prefs.update((draft) => {
    draft.autoRefresh = !draft.autoRefresh
  })

  const openReplace = () => {
    const dir = current().path()
    if (!dir) return
    ctx.dialogs.open((dialog) => <ReplaceDialog directory={dir} onClose={() => dialog.close()} />)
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
    if (alt && (key === "s" || key === "S")) {
      event.preventDefault()
      const dir = store.path()
      if (!dir) return
      void call("dirSize", { path: dir }).then((result) => {
        const { size, files, error } = result as { size: number; files: number; error?: string }
        if (error) ctx.toast.show({ title: error, variant: "error" })
        else ctx.toast.show({ title: ctx.t("dirSize.result", { size: formatSize(size), files: String(files) }) })
      })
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
      previewCursor()
      return
    }

    // Type-ahead by name.
    if (key.length === 1 && !ctrl && !alt) {
      typeAheadPush(key)
    }
  }

  return (
    <div class="exp-manager-wrap">
      <div class="exp-global-bar">
          <button type="button" aria-label={ctx.t("tool.hotlist")} title={ctx.t("tool.hotlist")} onClick={() => setHotlist((value) => !value)}>
            ★
          </button>
          <button type="button" aria-label={ctx.t("tool.undo")} title={ctx.t("tool.undo")} onClick={() => void undoLast()}>
            ↶
          </button>
          <button
            type="button"
            aria-label={ctx.t("tool.sync")}
            title={ctx.t("tool.sync")}
            classList={{ active: prefs.value.syncPanes }}
            onClick={toggleSync}
          >
            ⇆
          </button>
          <button
            type="button"
            aria-label={ctx.t("tool.autorefresh")}
            title={ctx.t("tool.autorefresh")}
            classList={{ active: prefs.value.autoRefresh }}
            onClick={toggleAutoRefresh}
          >
            ⟳
          </button>
          <button type="button" aria-label={ctx.t("menu.search")} title={ctx.t("replace.title")} onClick={openReplace}>
            ⇄
          </button>
          <button
            type="button"
            aria-label={ctx.t("tool.duplicates")}
            title={ctx.t("tool.duplicates")}
            onClick={() => {
              const dir = current().path()
              if (!dir) return
              ctx.dialogs.open((dialog) => <DuplicatesDialog directory={dir} onClose={() => dialog.close()} />)
            }}
          >
            ⧉
          </button>
          <button
            type="button"
            aria-label={ctx.t("tool.recycle")}
            title={ctx.t("tool.recycle")}
            onClick={() => ctx.dialogs.open((dialog) => <RecycleDialog onClose={() => dialog.close()} />)}
          >
            ♻
          </button>
          <button
            type="button"
            aria-label={ctx.t("tool.prefs")}
            title={ctx.t("tool.prefs")}
            onClick={() => ctx.dialogs.open((dialog) => <PrefsIODialog onClose={() => dialog.close()} />)}
          >
            ⚙
          </button>
          <button type="button" class="exp-help-right" aria-label={ctx.t("tool.help")} title={ctx.t("tool.help")} onClick={() => setHelpOpen((value) => !value)}>
            ?
          </button>
          <button type="button" aria-label={ctx.t("changelog.title")} title={ctx.t("changelog.title")} onClick={() => ctx.dialogs.open((dialog) => <ChangelogDialog onClose={() => dialog.close()} />)}>
            📜
          </button>
          <button type="button" aria-label={ctx.t("update.now")} title={ctx.t("update.now")} onClick={() => runUpdate()}>
            ⬇
          </button>
          <span class="exp-version" title={ctx.t("version.title")}>
            v{VERSION}
            <Show when={updateAvailable()}>
              <span class="exp-version-badge" title={ctx.t("version.new")}>●</span>
            </Show>
          </span>
        </div>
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

      <Show when={preview()}>
        {(path) => (
          <div class="exp-preview" classList={{ edit: previewEdit() }} tabIndex={0} ref={previewEl} onKeyDown={onPreviewKey}>
            <div class="exp-preview-bar">
              <span title={path()}>{path().split(/[\\/]/).pop()}</span>
              <button type="button" aria-label={ctx.t("close")} onClick={() => setPreview(undefined)}>
                ×
              </button>
            </div>
            <ViewerHost path={path()} edit={previewEdit()} />
          </div>
        )}
      </Show>

      <div class="exp-keyhints">
        <For
          each={[
            { k: "F1", t: ctx.t("tool.help"), run: () => setHelpOpen((value) => !value) },
            { k: "F2", t: ctx.t("menu.rename"), run: () => void opRename(deps()) },
            { k: "F3", t: ctx.t("menu.quickview"), run: () => previewCursor() },
            { k: "F4", t: ctx.t("menu.edit"), run: () => actions.edit() },
            { k: "F5", t: ctx.t("menu.copy"), run: () => void opCopy(deps()) },
            { k: "F6", t: ctx.t("menu.move"), run: () => void opMove(deps()) },
            { k: "F7", t: ctx.t("menu.mkdir"), run: () => void opMkdir(deps()) },
            { k: "F8", t: ctx.t("menu.delete"), run: () => void opDelete(deps()) },
            { k: "F9", t: ctx.t("tool.hidden"), run: () => ctx.stores.prefs.update((draft) => { draft.showHidden = !draft.showHidden }) },
          ]}
        >
          {(hint) => (
            <button type="button" class="exp-keyhint" onClick={hint.run}>
              <b>{hint.k}</b> {hint.t}
            </button>
          )}
        </For>
      </div>
      <Show when={hotlist()}>
        <HotlistPanel
          onClose={() => setHotlist(false)}
          onOpenDir={(path) => void left.load(path)}
          onOpenFile={(path) => {
            const entry: FsEntry = { name: path.split(/[\\/]/).pop() ?? path, path, type: "file", hidden: false }
            openEntry(entry)
          }}
        />
      </Show>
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
