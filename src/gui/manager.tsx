import { For, Show, createEffect, createSignal, onCleanup, onMount, type JSX } from "solid-js"
import { usePlugin, type SessionRef } from "@opencode/plugin/gui"
import { createPane, type PaneStore } from "./paneState.js"
import { Pane } from "./pane.js"

import { opCopy, opDelete, opMkdir, opMove, opRename, transfer, afterOperation } from "./ops.js"
import { popUndo, recordUndo } from "./undolog.js"
import { ContextMenu } from "./contextmenu.js"
import { buildMenu } from "./menu.js"
import { handleManagerKey } from "./keys.js"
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

import { basenameOf, joinPath, parentOf, splitArchive } from "./paths.js"
import { openInNativeViewer } from "./openfile.js"
import { guiLog } from "./log.js"
import { Explorer, type FsEntry, type FsOpResult } from "../rpc.js"
import { VERSION, type definition } from "./definition.js"

const FOCUS_EVENT = "opencode-explorer:focus"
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

  // The RPC client is typed per contract; keep a small dynamic helper for the panes.
  const call = async (method: string, input: Record<string, unknown>): Promise<unknown> => {
    const client = ctx.client.rpc(Explorer) as unknown as Record<string, (input: unknown) => Promise<unknown>>
    return client[method](input)
  }

  const showHidden = () => ctx.stores.prefs.value.showHidden

  // Persistence hooks: sort spec, filter history and cursor name per side.
  const prefs = ctx.stores.prefs
  const saved = {
    sort: (side: "left" | "right") => {
      const match = /^(\w+):(-?1)$/.exec(prefs.value.paneSort[side] ?? "")
      if (!match) return undefined
      const col = match[1]
      if (col !== "name" && col !== "size" && col !== "date") return undefined
      return { col: col as "name" | "size" | "date", dir: (match[2] === "-1" ? -1 : 1) as 1 | -1 }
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

  /** Instant refresh: watch a directory while auto-refresh is on. */
  const watchPath = (path: string) => {
    if (prefs.value.autoRefresh && path) void call("fsWatch", { path }).catch(() => undefined)
  }

  const left = createPane("left", { showHidden, mode: modeOf("left"), onLoaded: (p) => { mirror("left", p); watchPath(p) }, saved, rpc: (method, input) => call(method, input) as Promise<never> })
  const right = createPane("right", { showHidden, mode: modeOf("right"), onLoaded: (p) => { mirror("right", p); watchPath(p) }, saved, rpc: (method, input) => call(method, input) as Promise<never> })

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
  const reload = () => {
    void left.load()
    void right.load()
  }
  const reloadQuiet = () => {
    void left.load(undefined, { history: false })
    void right.load(undefined, { history: false })
  }
  const toggleHelp = () => setHelpOpen((value) => !value)
  const openHelp = () => setHelpOpen(true)

  /** Manual "check & update now" from the top bar. */
  const runUpdate = () => {
    void call("applyUpdate", {})
      .then((res) => {
        const r = res as { updated?: boolean }
        setUpdateAvailable(false)
        ctx.toast.show({ title: r.updated ? ctx.t("toast.updated") : ctx.t("update.upToDate") })
      })
      .catch(() => ctx.toast.show({ title: ctx.t("update.failed"), variant: "error" }))
  }

  // Keep the server auto-update flag in sync with the preference.
  createEffect(() => {
    void call("setAutoUpdate", { enabled: prefs.value.autoUpdate }).catch(() => undefined)
  })

  // Auto-refresh drives the directory watchers: on = watch both panes, off = stop.
  createEffect(() => {
    if (prefs.value.autoRefresh) {
      watchPath(left.path())
      watchPath(right.path())
    } else {
      void call("fsUnwatch", {}).catch(() => undefined)
    }
  })

  let container: HTMLDivElement | undefined
  const focus = () => container?.focus()

  let updateTimer: ReturnType<typeof setInterval> | undefined
  let offFsChanged: (() => void) | undefined

  onMount(() => {
    guiLog(ctx, "gui", "ManagerView mounted", { directory: props.session.directory, session: props.session.id })
    void Promise.all([
      left.load(saved.lastPath("left") ?? props.session.directory),
      right.load(saved.lastPath("right") ?? props.session.directory),
    ]).then(() => {
      synced = true
    })
    focus()
    window.addEventListener(FOCUS_EVENT, focus)
    container?.addEventListener("contextmenu", onContextCapture, true)
    window.addEventListener("opencode-explorer:help", openHelp)
    // Instant refresh: the server watches the panes' directories and notifies changes.
    offFsChanged = ctx.client.rpc(Explorer).events.on("fsChanged", (event) => {
      const data = (event as unknown as { data?: { directory?: string } }).data
      const directory = data?.directory
      if (!directory) return
      if (left.path() === directory) void left.load(undefined, { history: false })
      if (right.path() === directory) void right.load(undefined, { history: false })
    })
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
    clearInterval(updateTimer)
    offFsChanged?.()
    void call("fsUnwatch", {}).catch(() => undefined)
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

  // --- Viewer panel (native OpenCode) -------------------------------------------

  /** Opens a file in OpenCode's native viewer. */
  const openViewer = (path: string) => {
    guiLog(ctx, "gui", "openViewer", { path, session: props.session.id })
    if (!openInNativeViewer(ctx, props.session, path)) {
      ctx.toast.show({ title: ctx.t("viewer.missing"), variant: "error" })
    }
  }

  const openEntry = (entry: FsEntry) => {
    if (entry.type === "directory") {
      void current().cd(entry)
      return
    }
    // Keep the cursor on the opened file so F4 edits the same one.
    const idx = current().entries().indexOf(entry)
    if (idx >= 0) current().setCursor(idx)
    openViewer(entry.path)
  }

  /** F4: opens the cursor file in external software (configured editor, else the "open with" dialog). */
  const editEntry = async (entry: FsEntry) => {
    guiLog(ctx, "gui", "editEntry", { path: entry.path })
    const result = (await call("openInEditor", { path: entry.path, editor: prefs.value.editorApp })) as {
      ok: boolean
      error?: string
    }
    if (result.ok) return
    ctx.toast.show({ title: ctx.t("op.failed", { path: entry.name, error: result.error ?? "" }), variant: "error" })
    ctx.dialogs.open((dialog) => <OpenWithDialog path={entry.path} onClose={() => dialog.close()} />)
  }

  /** F3 / quick view: opens the cursor file in the native viewer. */
  const previewCursor = () => {
    const entry = current().cursorEntry()
    if (entry && entry.type === "file") openViewer(entry.path)
  }

  // --- Internal clipboard and paste ----------------------------------------------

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
    })) as FsOpResult
    await afterOperation(deps(), result)
  }

  // --- Context menu ---------------------------------------------------------------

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

  // --- Pane splitter ----------------------------------------------------------------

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

  // --- Actions ------------------------------------------------------------------------

  const actions: PaneActions = {
    mkdir: () => void opMkdir(deps()),
    copy: () => {
      // Inside an archive, "copy" adds the other pane's selection into it.
      const arch = splitArchive(current().path())
      if (arch) {
        const sources = other().selectedEntries().map((entry) => entry.path)
        if (sources.length === 0) return
        void Promise.all(sources.map((source) => call("archiveAdd", { archive: arch.archive, source }))).then(reloadQuiet)
        return
      }
      void opCopy(deps())
    },
    move: () => void opMove(deps()),
    remove: () => {
      // Inside an archive, delete removes the entries from the archive.
      const arch = splitArchive(current().path())
      if (arch) {
        const targets = current().selectedEntries()
        if (targets.length === 0) return
        void Promise.all(
          targets.map((entry) => call("archiveRemove", { archive: arch.archive, inner: splitArchive(entry.path)?.inner ?? "" })),
        ).then(reloadQuiet)
        return
      }
      void opDelete(deps())
    },
    edit: () => {
      const entry = current().cursorEntry()
      if (entry && entry.type === "file") editEntry(entry)
    },
    quickView: () => previewCursor(),
    refresh: reload,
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
      const result = (await call(ctrl ? "fsMove" : "fsCopy", { sources, destDir })) as FsOpResult
      await afterOperation(deps(), result)
    },
  }

  // --- Undo, sync and tool dialogs -----------------------------------------------------

  const undoLast = async () => {
    const op = popUndo()
    if (!op) {
      ctx.toast.show({ title: ctx.t("undo.none") })
      return
    }
    let label = ""
    if (op.kind === "copy") {
      label = op.destDir
      const dests = op.sources.map((source) => joinPath(op.destDir, basenameOf(source)))
      await call("fsDelete", { paths: dests })
    } else if (op.kind === "move") {
      label = op.destDir
      const byParent = new Map<string, string[]>()
      for (const source of op.sources) {
        const parent = parentOf(source)
        const list = byParent.get(parent) ?? []
        list.push(joinPath(op.destDir, basenameOf(source)))
        byParent.set(parent, list)
      }
      for (const [parent, sources] of byParent) await call("fsMove", { sources, destDir: parent })
    } else if (op.kind === "rename") {
      await call("fsRename", { path: op.to, newName: basenameOf(op.from) })
      label = op.from
    } else if (op.kind === "delete") {
      label = op.paths.join(", ")
      await call("recycleUndo", { paths: op.paths })
    } else {
      await call("fsDelete", { paths: [op.path] })
      label = op.path
    }
    ctx.toast.show({ title: ctx.t("undo.done", { path: label }) })
    reload()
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
    await afterOperation(deps(), result)
  }

  const toggleSync = () => ctx.stores.prefs.update((draft) => {
    draft.syncPanes = !draft.syncPanes
  })

  /** Ctrl+U: swaps the two panes' directories. */
  const swapPanes = () => {
    const l = left.path()
    const r = right.path()
    if (!l || !r) return
    void Promise.all([left.load(r, { history: false }), right.load(l, { history: false })])
  }

  const toggleAutoRefresh = () => ctx.stores.prefs.update((draft) => {
    draft.autoRefresh = !draft.autoRefresh
  })

  const openDialog = (component: (onClose: () => void) => JSX.Element) => {
    ctx.dialogs.open((dialog) => component(() => dialog.close()))
  }

  const onKeyDown = (event: KeyboardEvent) => {
    handleManagerKey(
      {
        ctx,
        store: current(),
        ops: deps(),
        setActive,
        togglePane: () => setActive(active() === "left" ? "right" : "left"),
        swapPanes,
        openEntry,
        editEntry,
        previewCursor,
        clipSet,
        paste,
        toggleHelp,
        typeAhead: typeAheadPush,
        focusFilter: () => {
          const input = container?.querySelector(".exp-pane.active .exp-filter") as HTMLInputElement | null
          input?.focus()
        },
        call,
      },
      event,
    )
  }

  // --- Rendering ------------------------------------------------------------------------

  const toolButton = (icon: string, label: string, run: () => void, extra?: { active?: boolean; className?: string; title?: string }) => (
    <button
      type="button"
      aria-label={ctx.t(label)}
      title={extra?.title ?? ctx.t(label)}
      class={extra?.className}
      classList={{ active: extra?.active === true }}
      onClick={run}
    >
      {icon}
    </button>
  )

  const keyHints = () => [
    { k: "F1", t: ctx.t("tool.help"), run: toggleHelp },
    { k: "F2", t: ctx.t("menu.rename"), run: () => void opRename(deps()) },
    { k: "F3", t: ctx.t("menu.quickview"), run: previewCursor },
    { k: "F4", t: ctx.t("menu.edit"), run: actions.edit },
    { k: "F5", t: ctx.t("menu.copy"), run: () => void opCopy(deps()) },
    { k: "F6", t: ctx.t("menu.move"), run: () => void opMove(deps()) },
    { k: "F7", t: ctx.t("menu.mkdir"), run: () => void opMkdir(deps()) },
    { k: "F8", t: ctx.t("menu.delete"), run: () => void opDelete(deps()) },
    { k: "F9", t: ctx.t("tool.hidden"), run: actions.toggleHidden },
  ]

  return (
    <div class="exp-manager-wrap">
      <div class="exp-global-bar">
        {toolButton("★", "tool.hotlist", () => setHotlist((value) => !value))}
        {toolButton("↶", "tool.undo", () => void undoLast())}
        {toolButton("⇆", "tool.sync", toggleSync, { active: prefs.value.syncPanes })}
        {toolButton("⇋", "tool.swap", swapPanes)}
        {toolButton("⟳", "tool.autorefresh", toggleAutoRefresh, { active: prefs.value.autoRefresh })}
        {toolButton("⇄", "replace.title", () => {
          const dir = current().path()
          if (!dir) return
          openDialog((onClose) => <ReplaceDialog directory={dir} onClose={onClose} />)
        }, { title: ctx.t("replace.title") })}
        {toolButton("⧉", "tool.duplicates", () => {
          const dir = current().path()
          if (!dir) return
          openDialog((onClose) => <DuplicatesDialog directory={dir} onClose={onClose} />)
        })}
        {toolButton("♻", "tool.recycle", () => openDialog((onClose) => <RecycleDialog onClose={onClose} />))}
        {toolButton("⚙", "tool.prefs", () => openDialog((onClose) => <PrefsIODialog onClose={onClose} />))}
        {toolButton("?", "tool.help", toggleHelp, { className: "exp-help-right" })}
        {toolButton("📜", "changelog.title", () => openDialog((onClose) => <ChangelogDialog onClose={onClose} />))}
        {toolButton("⬇", "update.now", runUpdate)}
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

      <div class="exp-keyhints">
        <For each={keyHints()}>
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
          onOpenFile={(path) => openEntry({ name: basenameOf(path), path, type: "file", hidden: false })}
        />
      </Show>
      <Show when={helpOpen()}>
        <HelpOverlay onClose={() => setHelpOpen(false)} />
      </Show>
      <Show when={menu()}>
        {(state) => (
          <ContextMenu
            x={state().x}
            y={state().y}
            entries={() =>
              buildMenu({
                ctx,
                store: current(),
                other: other(),
                targets: state().targets,
                call,
                openEntry,
                editEntry,
                previewCursor,
                clipSet,
                paste,
                hasClip: clip() !== undefined,
                copyPath: actions.copyPath,
                promptTransfer: (method) => void promptTransfer(method),
                reload: reloadQuiet,
              })
            }
            onClose={() => setMenu(undefined)}
          />
        )}
      </Show>
    </div>
  )
}