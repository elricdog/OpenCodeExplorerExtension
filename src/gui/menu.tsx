import type { SetupContext } from "@opencode/plugin/gui"
import type { definition } from "./definition.js"
import type { MenuEntry } from "./contextmenu.js"
import type { PaneStore } from "./paneState.js"
import { formatSize } from "./paneState.js"
import type { FsEntry } from "../rpc.js"
import { extensionOf } from "./viewer/kind.js"
import { normPath } from "./paths.js"
import { opDelete, opDiff, opMkdir, opProperties, opRename } from "./ops.js"
import { openRenameBatch } from "./rename.js"
import { ArchiveDialog, OpenWithDialog } from "./tools.js"

type Ctx = SetupContext<typeof definition>

/** Everything the context menu needs from the manager. */
export interface MenuDeps {
  ctx: Ctx
  store: PaneStore
  other: PaneStore
  targets: FsEntry[]
  call: (method: string, input: Record<string, unknown>) => Promise<unknown>
  openEntry: (entry: FsEntry) => void
  editEntry: (entry: FsEntry) => void
  previewCursor: () => void
  clipSet: (mode: "copy" | "move") => void
  paste: () => void
  hasClip: boolean
  copyPath: (text: string) => void
  promptTransfer: (method: "fsCopy" | "fsMove") => void
  reload: () => void
}

/** Runs an RPC that returns { ok, error? } and toasts the error when it fails. */
async function runOk(deps: MenuDeps, method: string, input: Record<string, unknown>): Promise<void> {
  const { ok, error } = (await deps.call(method, input)) as { ok: boolean; error?: string }
  if (!ok) deps.ctx.toast.show({ title: error ?? "", variant: "error" })
}

/** Recursive size of a directory, reported as a toast. */
export async function showDirSize(ctx: Ctx, call: MenuDeps["call"], path: string): Promise<void> {
  const { size, files, error } = (await call("dirSize", { path })) as { size: number; files: number; error?: string }
  if (error) ctx.toast.show({ title: error, variant: "error" })
  else ctx.toast.show({ title: ctx.t("dirSize.result", { size: formatSize(size), files: String(files) }) })
}

/** Builds the right-click menu for the current selection (or the empty-space menu). */
export function buildMenu(deps: MenuDeps): MenuEntry[] {
  const { ctx, store, targets } = deps
  const one = targets.length === 1 ? targets[0] : undefined

  if (targets.length === 0) {
    return [
      { label: ctx.t("menu.paste"), hint: "Ctrl+V", disabled: !deps.hasClip, run: () => void deps.paste() },
      { separator: true },
      { label: ctx.t("menu.mkdir"), hint: "F7", run: () => void opMkdir({ ctx, active: store, other: deps.other }) },
    ]
  }

  const gitStageRun = (stage: boolean) => () =>
    one &&
    void runOk(deps, "gitStage", { directory: store.path(), paths: [one.path], stage }).then(() => deps.reload())

  return [
    { label: ctx.t("menu.open"), hint: "Enter", run: () => targets.forEach((entry) => deps.openEntry(entry)) },
    { label: ctx.t("menu.edit"), hint: "F4", disabled: !one || one.type !== "file", run: () => one && deps.editEntry(one) },
    { label: ctx.t("menu.quickview"), hint: "F3", run: () => deps.previewCursor() },
    { separator: true },
    {
      label: ctx.t("menu.clipboard"),
      submenu: [
        { label: ctx.t("menu.copy"), hint: "Ctrl+C", run: () => deps.clipSet("copy") },
        { label: ctx.t("menu.cut"), hint: "Ctrl+X", run: () => deps.clipSet("move") },
        { label: ctx.t("menu.paste"), hint: "Ctrl+V", disabled: !deps.hasClip, run: () => void deps.paste() },
        { separator: true },
        { label: ctx.t("menu.copyPath"), disabled: !one, run: () => one && deps.copyPath(one.path) },
        { label: ctx.t("menu.copyName"), disabled: !one, run: () => one && deps.copyPath(one.name) },
        {
          label: ctx.t("menu.copyRelPath"),
          disabled: !one,
          run: () => {
            const dir = store.path()
            if (!one || !dir) return
            const dirN = normPath(dir)
            const pathN = normPath(one.path)
            const relative = pathN.startsWith(dirN) ? pathN.slice(dirN.length).replace(/^[\\/]+/, "") : one.path
            deps.copyPath(relative)
          },
        },
        { label: ctx.t("menu.copyNames"), run: () => deps.copyPath(store.selectedEntries().map((entry) => entry.name).join("\n")) },
      ],
    },
    {
      label: ctx.t("menu.fileGroup"),
      submenu: [
        { label: ctx.t("menu.rename"), hint: "F2", disabled: !one, run: () => one && void opRename({ ctx, active: store, other: deps.other }) },
        { label: ctx.t("menu.renameBatch"), run: () => openRenameBatch({ ctx, entries: targets, onDone: deps.reload }) },
        { label: ctx.t("menu.delete"), hint: "F8", danger: true, run: () => void opDelete({ ctx, active: store, other: deps.other }) },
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
          run: () => one && void showDirSize(ctx, deps.call, one.path),
        },
        { label: ctx.t("menu.openWith"), disabled: !one || one.type !== "file", run: () => one && ctx.dialogs.open((dialog) => <OpenWithDialog path={one.path} onClose={() => dialog.close()} />) },
        {
          label: ctx.t("menu.archiveList"),
          disabled: !one || !["zip", "tar", "gz", "tgz", "7z"].includes(extensionOf(one.path)),
          run: () => one && ctx.dialogs.open((dialog) => <ArchiveDialog path={one.path} destDir={store.path()} onClose={() => dialog.close()} />),
        },
        { separator: true },
        { label: ctx.t("menu.copyTo"), run: () => void deps.promptTransfer("fsCopy") },
        { label: ctx.t("menu.moveTo"), run: () => void deps.promptTransfer("fsMove") },
      ],
    },
    { separator: true },
    {
      label: ctx.t("menu.shellGroup"),
      submenu: [
        { label: ctx.t("menu.shellOpen"), disabled: !one, run: () => one && void runOk(deps, "shellOpen", { path: one.path }) },
        { label: ctx.t("menu.explorer"), disabled: !one, run: () => one && void runOk(deps, "showInExplorer", { path: one.path }) },
      ],
    },
  ]
}