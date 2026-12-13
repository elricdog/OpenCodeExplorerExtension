import { For, Show, createEffect, createSignal, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadTextResult } from "../../rpc.js"
import type { definition } from "../definition.js"
import { highlightLine } from "./highlight.js"
import { languageOf } from "./kind.js"

const MAX_LINES = 3000
const CONFLICT = "conflict"

/** Code/text viewer with an inline editor (F4, Ctrl+S) and external editor launch. */
export function TextViewer(props: { path: string; edit?: boolean }) {
  const ctx = usePlugin<typeof definition>()
  const [result, setResult] = createSignal<FsReadTextResult | undefined>(undefined)
  const [loading, setLoading] = createSignal(true)
  const [editing, setEditing] = createSignal(props.edit === true)
  const [draft, setDraft] = createSignal("")
  const [dirty, setDirty] = createSignal(false)
  const [baseMtime, setBaseMtime] = createSignal(0)
  const [saving, setSaving] = createSignal(false)

  const load = async () => {
    setLoading(true)
    try {
      const text = (await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult
      setResult(text)
      const stat = (await ctx.client.rpc(Explorer).fsStat({ path: props.path })) as { mtimeMs: number }
      setBaseMtime(stat.mtimeMs ?? 0)
      // Seed the draft on first load and after saves; never clobber live edits.
      if (!editing() || !dirty()) setDraft(text.text ?? "")
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void load()
  })

  const startEdit = () => {
    setDraft(result()?.text ?? "")
    setDirty(false)
    setEditing(true)
  }

  const save = async () => {
    if (saving()) return
    setSaving(true)
    try {
      const attempt = async (expectedMtimeMs?: number) =>
        (await ctx.client.rpc(Explorer).fsWriteText({
          path: props.path,
          text: draft(),
          encoding: result()?.encoding ?? "utf-8",
          expectedMtimeMs,
        })) as { ok: boolean; error?: string }
      let outcome = await attempt(baseMtime())
      if (!outcome.ok && outcome.error === CONFLICT) {
        const overwrite = await ctx.dialogs.confirm({
          title: ctx.t("edit.conflict.title"),
          description: ctx.t("edit.conflict.desc"),
          confirm: ctx.t("edit.conflict.overwrite"),
          danger: true,
        })
        if (!overwrite) return
        outcome = await attempt(undefined)
      }
      if (!outcome.ok) {
        ctx.toast.show({ title: outcome.error ?? "", variant: "error" })
        return
      }
      setDirty(false)
      await load()
      ctx.toast.show({ title: ctx.t("edit.saved") })
    } finally {
      setSaving(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const ctrl = event.ctrlKey || event.metaKey
    if (ctrl && (event.key === "s" || event.key === "S")) {
      event.preventDefault()
      if (editing()) void save()
      return
    }
    if (event.key === "F4" && !(event.target as HTMLElement)?.closest?.("textarea")) {
      event.preventDefault()
      if (editing()) {
        if (dirty()) {
          void ctx.dialogs
            .confirm({ title: ctx.t("edit.discard.title"), confirm: ctx.t("edit.discard"), danger: true })
            .then((ok) => {
              if (ok) {
                setEditing(false)
                setDirty(false)
                void load()
              }
            })
        } else {
          setEditing(false)
          setDirty(false)
          void load()
        }
      } else if (result()?.encoding !== "binary") {
        startEdit()
      }
    }
  }

  const lines = () => (result()?.text ?? "").split("\n").slice(0, MAX_LINES)
  const wrapClass = () => (ctx.stores.prefs.value.viewerWrap ? "exp-viewer-code-wrap" : "")

  return (
    <div class="exp-viewer" tabIndex={0} onKeyDown={onKeyDown}>
      <div class="exp-viewer-bar">
        <span>{languageOf(props.path)}</span>
        <Show when={result()}>
          <span>{lines().length} línies</span>
          <span>{result()!.encoding}</span>
          <span>{result()!.size} B</span>
          <Show when={result()!.truncated}>
            <span class="exp-viewer-warn">{ctx.t("viewer.truncated")}</span>
          </Show>
          <Show when={editing()}>
            <span class="exp-viewer-edit-badge">{dirty() ? ctx.t("edit.dirty") : ctx.t("edit.editing")}</span>
          </Show>
        </Show>
        <Show when={result()?.error}>
          <span class="exp-viewer-warn">{result()!.error}</span>
        </Show>
        <span class="exp-viewer-actions">
          <Show when={!editing()}>
            <button
              type="button"
              title={`${ctx.t("edit.edit")} (F4)`}
              disabled={loading() || result()?.encoding === "binary" || result()?.truncated === true}
              onClick={startEdit}
            >
              ✎
            </button>
          </Show>
          <Show when={editing()}>
            <button type="button" title={`${ctx.t("edit.save")} (Ctrl+S)`} disabled={!dirty() || saving()} onClick={() => void save()}>
              💾
            </button>
            <button
              type="button"
              title={ctx.t("edit.revert")}
              onClick={() => {
                setDraft(result()?.text ?? "")
                setDirty(false)
              }}
            >
              ↩
            </button>
          </Show>
          <button
            type="button"
            title={ctx.t("edit.external")}
            onClick={() => {
              void ctx.client.rpc(Explorer).openInEditor({ path: props.path, editor: ctx.stores.prefs.value.editorApp })
            }}
          >
            ↗
          </button>
        </span>
      </div>
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <Show when={editing()}>
        <textarea
          class="exp-viewer-editor"
          spellcheck={false}
          value={draft()}
          onInput={(event) => {
            setDraft(event.currentTarget.value)
            setDirty(true)
          }}
        />
      </Show>
      <Show when={!editing() && !loading() && result()?.text !== undefined}>
        <div class={`exp-viewer-code ${wrapClass()}`}>
          <For each={lines()}>
            {(line, index) => {
              let code: HTMLSpanElement | undefined
              createEffect(() => {
                if (code) code.innerHTML = highlightLine(line)
              })
              return (
                <div class="exp-line">
                  <span class="exp-lineno">{index() + 1}</span>
                  <span class="exp-code" ref={code} />
                </div>
              )
            }}
          </For>
        </div>
      </Show>
    </div>
  )
}
