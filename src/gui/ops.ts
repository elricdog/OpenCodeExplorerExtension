import { Explorer } from "../rpc.js"
import type { FsOpResult } from "../rpc.js"
import type { PaneStore } from "./paneState.js"
import type { definition } from "./definition.js"
import type { SetupContext } from "@opencode/plugin/gui"

type Ctx = SetupContext<typeof definition>

interface OpsDeps {
  ctx: Ctx
  active: PaneStore
  other: PaneStore
}

/** Reloads both panes after an operation and reports per-item errors. */
async function afterOperation(deps: OpsDeps, result: FsOpResult | { ok: boolean; error?: string }): Promise<void> {
  const failures: { path: string; error?: string }[] =
    "results" in result
      ? result.results.filter((item) => !item.ok).map((item) => ({ path: item.path, error: item.error }))
      : result.ok
        ? []
        : [{ path: "", error: result.error }]
  for (const failure of failures) {
    deps.ctx.toast.show({
      title: deps.ctx.t("op.failed", { path: failure.path, error: failure.error ?? "" }),
      variant: "error",
    })
  }
  await Promise.all([deps.active.load(), deps.other.load()])
}

/** F5: copies the active pane's selection into the other pane's folder. */
export async function opCopy(deps: OpsDeps): Promise<void> {
  const targets = deps.active.selectedEntries()
  if (targets.length === 0) return
  const destDir = deps.other.path()
  if (!destDir) {
    deps.ctx.toast.show({ title: deps.ctx.t("op.noDestination") })
    return
  }
  const result = (await deps.ctx.client.rpc(Explorer).fsCopy({
    sources: targets.map((entry) => entry.path),
    destDir,
  })) as FsOpResult
  await afterOperation(deps, result)
}

/** F6: moves the selection into the other pane's folder; renames when it is the same folder. */
export async function opMove(deps: OpsDeps): Promise<void> {
  const targets = deps.active.selectedEntries()
  if (targets.length === 0) return
  const destDir = deps.other.path()
  const activePath = deps.active.path()

  if (destDir === activePath) {
    // Same folder: F6 renames the cursor entry, Total Commander style.
    const entry = deps.active.cursorEntry()
    if (!entry) return
    const newName = await deps.ctx.dialogs.prompt({
      title: deps.ctx.t("op.rename.title"),
      placeholder: entry.name,
    })
    if (!newName || newName === entry.name) return
    const result = (await deps.ctx.client.rpc(Explorer).fsRename({ path: entry.path, newName })) as {
      ok: boolean
      error?: string
    }
    await afterOperation(deps, result)
    return
  }

  if (!destDir) {
    deps.ctx.toast.show({ title: deps.ctx.t("op.noDestination") })
    return
  }
  const result = (await deps.ctx.client.rpc(Explorer).fsMove({
    sources: targets.map((entry) => entry.path),
    destDir,
  })) as FsOpResult
  await afterOperation(deps, result)
}

/** F7: creates a folder in the active pane. */
export async function opMkdir(deps: OpsDeps): Promise<void> {
  const name = await deps.ctx.dialogs.prompt({ title: deps.ctx.t("op.mkdir.title") })
  if (!name) return
  const target = deps.active.path()
  if (!target) {
    deps.ctx.toast.show({ title: deps.ctx.t("op.noDestination") })
    return
  }
  const separator = target.includes("/") ? "/" : "\\"
  const path = `${target.replace(/[\\/]$/, "")}${separator}${name}`
  const result = (await deps.ctx.client.rpc(Explorer).fsMkdir({ path })) as { ok: boolean; error?: string }
  await afterOperation(deps, result)
}

/** F8: deletes the selection (or the cursor entry) after a clear confirmation. */
export async function opDelete(deps: OpsDeps): Promise<void> {
  const targets = deps.active.selectedEntries()
  if (targets.length === 0) return
  const ok = await deps.ctx.dialogs.confirm({
    title: deps.ctx.t("op.delete.title", { count: targets.length }),
    description: targets
      .slice(0, 5)
      .map((entry) => entry.name)
      .join(", ") + (targets.length > 5 ? ` +${targets.length - 5}` : ""),
    confirm: deps.ctx.t("op.delete"),
    danger: true,
  })
  if (!ok) return
  const result = (await deps.ctx.client.rpc(Explorer).fsDelete({
    paths: targets.map((entry) => entry.path),
  })) as FsOpResult
  await afterOperation(deps, result)
}