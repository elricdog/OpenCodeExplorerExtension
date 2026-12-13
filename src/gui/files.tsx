import { For, Show, createEffect, createSignal } from "solid-js"
import { Explorer } from "../rpc.js"
import { usePlugin } from "@opencode/plugin/gui"
import type { definition } from "./definition.js"
import type { FsEntry, FsListResult } from "../rpc.js"

interface FilesViewProps {
  session: { directory: string }
}

/**
 * Phase 0 of the file manager: a single listing of the session directory with
 * path navigation. The dual-pane Total Commander style manager replaces this
 * in phase 2.
 */
export function FilesView(props: FilesViewProps) {
  const ctx = usePlugin<typeof definition>()
  const [path, setPath] = createSignal(props.session.directory)
  const [entries, setEntries] = createSignal<FsEntry[]>([])
  const [parent, setParent] = createSignal("")
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [loading, setLoading] = createSignal(false)

  const load = async (target: string) => {
    setLoading(true)
    setError(undefined)
    try {
      const result = (await ctx.client.rpc(Explorer).fsList({ path: target })) as FsListResult
      setEntries(result.entries)
      setParent(result.parent)
      setError(result.error)
      setPath(target)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  createEffect(() => {
    void load(props.session.directory)
  })

  const open = (entry: FsEntry) => {
    if (entry.type === "directory") void load(entry.path)
    else ctx.toast.show({ title: ctx.t("toast.viewerSoon") })
  }

  return (
    <div class="explorer">
      <div class="explorer-bar">
        <button type="button" disabled={!parent()} onClick={() => parent() && void load(parent())}>
          {ctx.t("up")}
        </button>
        <span class="explorer-path" title={path()}>
          {path()}
        </span>
      </div>
      <div class="explorer-list">
        <Show when={loading()}>
          <div class="explorer-empty">…</div>
        </Show>
        <Show when={error()}>
          <div class="explorer-error">{error()}</div>
        </Show>
        <Show when={!loading() && !error() && entries().length === 0}>
          <div class="explorer-empty">{ctx.t("empty")}</div>
        </Show>
        <For each={entries()}>
          {(entry) => (
            <div
              class="explorer-row"
              classList={{ dir: entry.type === "directory" }}
              onClick={() => open(entry)}
              title={entry.path}
            >
              <span>{entry.type === "directory" ? "📁" : "📄"}</span>
              <span>{entry.name}</span>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}