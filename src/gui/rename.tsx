import { For, Show, createMemo, createSignal } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../rpc.js"
import type { FsEntry } from "../rpc.js"
import type { definition } from "./definition.js"
import type { SetupContext } from "@opencode/plugin/gui"

type Ctx = SetupContext<typeof definition>

interface RenameDeps {
  ctx: Ctx
  entries: FsEntry[]
  onDone: () => void
}

/** Opens the batch rename dialog for the given entries. */
export function openRenameBatch(deps: RenameDeps): void {
  deps.ctx.dialogs.open((dialog) => <RenameDialog deps={deps} onClose={() => dialog.close()} />)
}

/** Computes the new name for one entry under the current batch-rename draft. */
function newNameFor(
  entry: FsEntry,
  mode: "prefix" | "regex",
  pattern: string,
  replacement: string,
  counter: number,
  padding: number,
  keepExt: boolean,
): string {
  const token = String(counter).padStart(padding, "0")
  const base = entry.name.replace(/\[C\]/g, token)
  if (mode === "prefix") {
    if (!keepExt) return `${pattern}${base}${replacement}`
    const dot = base.lastIndexOf(".")
    if (dot <= 0) return `${pattern}${base}${replacement}`
    return `${pattern}${base.slice(0, dot)}${replacement}${base.slice(dot)}`
  }
  try {
    return base.replace(new RegExp(pattern, "g"), replacement).replace(/\[C\]/g, token)
  } catch {
    return base
  }
}

/** Batch rename dialog with live preview (Total Commander Multi-Rename style). */
export function RenameDialog(props: { deps: RenameDeps; onClose: () => void }) {
  const ctx = usePlugin<typeof definition>()
  const [mode, setMode] = createSignal<"prefix" | "regex">("prefix")
  const [pattern, setPattern] = createSignal("")
  const [replacement, setReplacement] = createSignal("")
  const [counter, setCounter] = createSignal(1)
  const [padding, setPadding] = createSignal(2)
  const [keepExt, setKeepExt] = createSignal(false)
  const [busy, setBusy] = createSignal(false)

  const preview = createMemo(() => {
    const items = props.deps.entries.map((entry, index) => ({
      entry,
      next: newNameFor(entry, mode(), pattern(), replacement(), counter() + index, padding(), keepExt()),
      collision: false,
    }))
    const counts = new Map<string, number>()
    for (const item of items) counts.set(item.next, (counts.get(item.next) ?? 0) + 1)
    for (const item of items) item.collision = (counts.get(item.next) ?? 0) > 1
    return items
  })

  const apply = async () => {
    setBusy(true)
    try {
      for (const item of preview()) {
        if (item.next === item.entry.name) continue
        await ctx.client.rpc(Explorer).fsRename({ path: item.entry.path, newName: item.next })
      }
      props.onClose()
      props.deps.onDone()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class="exp-rename">
      <h2>{ctx.t("rename.title")}</h2>
      <div class="exp-rename-row">
        <select
          value={mode()}
          onChange={(event) => setMode(event.currentTarget.value as "prefix" | "regex")}
        >
          <option value="prefix">{ctx.t("rename.mode.prefix")}</option>
          <option value="regex">{ctx.t("rename.mode.regex")}</option>
        </select>
        <input
          class="exp-rename-input"
          type="text"
          placeholder={ctx.t("rename.pattern")}
          value={pattern()}
          onInput={(event) => setPattern(event.currentTarget.value)}
        />
        <input
          class="exp-rename-input"
          type="text"
          placeholder={ctx.t("rename.replacement")}
          value={replacement()}
          onInput={(event) => setReplacement(event.currentTarget.value)}
        />
        <input
          class="exp-rename-counter"
          type="text"
          title={ctx.t("rename.counter")}
          value={String(counter())}
          onInput={(event) => setCounter(Number(event.currentTarget.value) || 1)}
        />
        <input
          class="exp-rename-counter"
          type="text"
          title={ctx.t("rename.padding")}
          value={String(padding())}
          onInput={(event) => setPadding(Number(event.currentTarget.value) || 1)}
        />
        <label>
          <input type="checkbox" checked={keepExt()} onChange={(event) => setKeepExt(event.currentTarget.checked)} />{" "}
          {ctx.t("rename.keepExt")}
        </label>
      </div>
      <div class="exp-rename-preview">
        <For each={preview()}>
          {(item) => (
            <div
              class="exp-rename-item"
              classList={{ same: item.next === item.entry.name, collision: item.collision }}
            >
              <span>{item.entry.name}</span>
              <span>→</span>
              <span>{item.next}</span>
            </div>
          )}
        </For>
        <Show when={preview().length === 0}>
          <div class="exp-rename-item">{ctx.t("rename.empty")}</div>
        </Show>
      </div>
      <div class="exp-rename-actions">
        <button type="button" disabled={busy()} onClick={() => void apply()}>
          {ctx.t("rename.apply")}
        </button>
        <button type="button" onClick={() => props.onClose()}>
          {ctx.t("close")}
        </button>
      </div>
    </div>
  )
}


