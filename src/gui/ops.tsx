import { For, Show } from "solid-js"
import { recordUndo } from "./undolog.js"
import { Explorer } from "../rpc.js"
import type { FsEntry, FsOpResult } from "../rpc.js"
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

/** Runs a batch transfer; on collisions, asks to overwrite and retries. */
export async function transfer(
  deps: OpsDeps,
  method: "fsCopy" | "fsMove",
  sources: string[],
  destDir: string,
): Promise<FsOpResult> {
  let result = (await deps.ctx.client.rpc(Explorer)[method]({ sources, destDir })) as FsOpResult
  const collided = result.results.some((item) => !item.ok && /already exists/i.test(item.error ?? ""))
  if (collided) {
    const overwrite = await deps.ctx.dialogs.confirm({
      title: deps.ctx.t("op.overwrite.title"),
      description: deps.ctx.t("op.overwrite.desc"),
      confirm: deps.ctx.t("op.overwrite"),
      danger: true,
    })
    if (overwrite) result = (await deps.ctx.client.rpc(Explorer)[method]({ sources, destDir, overwrite: true })) as FsOpResult
  }
  return result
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
  const sources = targets.map((entry) => entry.path)
  const result = await transfer(deps, "fsCopy", sources, destDir)
  recordUndo({ kind: "copy", sources, destDir })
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
    if (result.ok) {
      const parent = entry.path.split(/[\\/]/).slice(0, -1).join("\\")
      recordUndo({ kind: "rename", from: entry.path, to: `${parent}\\${newName}` })
    }
    await afterOperation(deps, result)
    return
  }

  if (!destDir) {
    deps.ctx.toast.show({ title: deps.ctx.t("op.noDestination") })
    return
  }
  const sources = targets.map((entry) => entry.path)
  const result = await transfer(deps, "fsMove", sources, destDir)
  recordUndo({ kind: "move", sources, destDir })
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
  if (result.ok) recordUndo({ kind: "mkdir", path })
  await afterOperation(deps, result)
}

/** F2: renames the cursor entry in place. */
export async function opRename(deps: OpsDeps): Promise<void> {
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
  if (result.ok) {
    const parent = entry.path.split(/[\\/]/).slice(0, -1).join("\\")
    recordUndo({ kind: "rename", from: entry.path, to: `${parent}\\${newName}` })
  }
  await afterOperation(deps, result)
}

/** Context menu: a properties dialog for one entry. */
export async function opProperties(ctx: Ctx, entry: FsEntry): Promise<void> {
  const result = (await ctx.client.rpc(Explorer).fsDetails({ paths: [entry.path] })) as {
    entries: { path: string; size: number; mtimeMs: number; birthtimeMs: number; readonly: boolean; isFile: boolean; isDirectory: boolean; error?: string }[]
  }
  const detail = result.entries[0]
  ctx.dialogs.open((dialog) => (
    <div class="exp-props">
      <h2>{entry.name}</h2>
      <table>
        <tr>
          <td>{ctx.t("props.type")}</td>
          <td>{detail?.isDirectory ? ctx.t("props.directory") : ctx.t("props.file")}</td>
        </tr>
        <tr>
          <td>{ctx.t("props.size")}</td>
          <td>{detail ? formatBytes(detail.size) : "—"}</td>
        </tr>
        <tr>
          <td>{ctx.t("props.modified")}</td>
          <td>{detail ? new Date(detail.mtimeMs).toLocaleString() : "—"}</td>
        </tr>
        <tr>
          <td>{ctx.t("props.created")}</td>
          <td>{detail ? new Date(detail.birthtimeMs).toLocaleString() : "—"}</td>
        </tr>
        <tr>
          <td>{ctx.t("props.readonly")}</td>
          <td>{detail?.readonly ? ctx.t("props.yes") : ctx.t("props.no")}</td>
        </tr>
        <tr>
          <td>{ctx.t("props.path")}</td>
          <td class="exp-props-path">{entry.path}</td>
        </tr>
      </table>
      <button type="button" onClick={() => dialog.close()}>{ctx.t("close")}</button>
    </div>
  ))
}

/** Context menu: the unified git diff of one file, in a dialog. */
/** Splits a unified diff into side-by-side rows. */
function parseDiff(diff: string): { l?: string; r?: string; kind: string }[] {
  const rows: { l?: string; r?: string; kind: string }[] = []
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("@@")) rows.push({ l: line, r: "", kind: "hunk" })
    else if (line.startsWith("-")) rows.push({ l: line.slice(1), kind: "del" })
    else if (line.startsWith("+")) rows.push({ r: line.slice(1), kind: "add" })
    else if (line.startsWith(" ")) rows.push({ l: line.slice(1), r: line.slice(1), kind: "same" })
  }
  return rows
}

export async function opDiff(ctx: Ctx, entry: FsEntry): Promise<void> {
  const result = (await ctx.client.rpc(Explorer).gitDiff({ path: entry.path })) as { diff: string; error?: string }
  const rows = parseDiff(result.diff ?? "")
  ctx.dialogs.open((dialog) => (
    <div class="exp-diff">
      <h2>{entry.name}</h2>
      <Show when={result.error}>
        <p class="exp-viewer-warn">{result.error}</p>
      </Show>
      <Show when={rows.length > 0}>
        <div class="exp-diff-cols">
          <For each={rows}>
            {(row) => (
              <div class={`exp-diff-row ${row.kind}`}>
                <span class="exp-diff-l">{row.l ?? ""}</span>
                <span class="exp-diff-r">{row.r ?? ""}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
      <Show when={rows.length === 0}>
        <pre class="exp-diff-body">{result.diff || ctx.t("diff.empty")}</pre>
      </Show>
      <button type="button" onClick={() => dialog.close()}>{ctx.t("close")}</button>
    </div>
  ))
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

/** F8: deletes the selection (or the cursor entry) after a clear confirmation. */
export async function opDelete(deps: OpsDeps, permanent = false): Promise<void> {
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
  const paths = targets.map((entry) => entry.path)
  const useRecycle = !permanent && deps.ctx.stores.prefs.value.useRecycleBin
  const result = (await deps.ctx.client.rpc(Explorer)[useRecycle ? "recycle" : "fsDelete"]({
    paths,
  })) as FsOpResult
  await afterOperation(deps, result)
}