import { For, Show, createEffect, createSignal } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../rpc.js"
import { defaultPrefs } from "./definition.js"
import type { definition, Prefs } from "./definition.js"
import type { SetupContext } from "@opencode/plugin/gui"
import { formatSize } from "./paneState.js"

type Ctx = SetupContext<typeof definition>

interface DialogProps {
  onClose: () => void
}

interface ReplaceItem {
  path: string
  relative: string
  count: number
  preview: string[]
}

/** Search & replace inside a directory, with live preview and optional backups. */
export function ReplaceDialog(props: { directory: string } & DialogProps) {
  const ctx = usePlugin<typeof definition>()
  const [query, setQuery] = createSignal("")
  const [replacement, setReplacement] = createSignal("")
  const [isRegex, setIsRegex] = createSignal(false)
  const [caseSensitive, setCaseSensitive] = createSignal(false)
  const [backup, setBackup] = createSignal(false)
  const [results, setResults] = createSignal<ReplaceItem[]>([])
  const [scanned, setScanned] = createSignal(0)
  const [busy, setBusy] = createSignal(false)

  async function runPreview(apply: boolean) {
    setBusy(true)
    try {
      const result = (await ctx.client.rpc(Explorer).replaceInFiles({
        query: query(),
        replacement: replacement(),
        directory: props.directory,
        isRegex: isRegex(),
        caseSensitive: caseSensitive(),
        apply,
        backup: backup(),
      })) as { results: { path: string; relative: string; count: number; preview: string[] }[]; scanned: number; error?: string }
      setResults(result.results ?? [])
      setScanned(result.scanned ?? 0)
      if (apply) {
        props.onClose()
        ctx.toast.show({ title: ctx.t("replace.apply") })
      }
    } finally {
      setBusy(false)
    }
  }

  createEffect(() => {
    if (query().trim()) void runPreview(false)
  })

  return (
    <div class="exp-replace">
      <h2>{ctx.t("replace.title")}</h2>
      <div class="exp-replace-row">
        <input
          class="exp-replace-input"
          type="text"
          placeholder={ctx.t("replace.find")}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <input
          class="exp-replace-input"
          type="text"
          placeholder={ctx.t("replace.with")}
          value={replacement()}
          onInput={(event) => setReplacement(event.currentTarget.value)}
        />
        <label>
          <input type="checkbox" checked={isRegex()} onChange={(e) => setIsRegex(e.currentTarget.checked)} /> .*
        </label>
        <label>
          <input type="checkbox" checked={caseSensitive()} onChange={(e) => setCaseSensitive(e.currentTarget.checked)} /> Aa
        </label>
        <label>
          <input type="checkbox" checked={backup()} onChange={(e) => setBackup(e.currentTarget.checked)} /> .bak
        </label>
      </div>
      <div class="exp-replace-preview">
        <For each={results()}>
          {(item) => (
            <div class="exp-replace-item">
              <span class="exp-replace-file">{item.relative}</span>
              <span class="exp-replace-count">{item.count}</span>
              <For each={item.preview}>
                {(line) => <span class="exp-replace-line">{line}</span>}
              </For>
            </div>
          )}
        </For>
        <Show when={results().length === 0}>
          <div class="exp-replace-item">{ctx.t("replace.none")}</div>
        </Show>
        <Show when={scanned() > 0}>
          <div class="exp-replace-item">{ctx.t("search.scanned")}: {scanned()}</div>
        </Show>
      </div>
      <div class="exp-replace-actions">
        <button type="button" disabled={busy() || !query().trim()} onClick={() => void runPreview(true)}>
          {ctx.t("replace.apply")}
        </button>
        <button type="button" onClick={() => props.onClose()}>
          {ctx.t("close")}
        </button>
      </div>
    </div>
  )
}

/** Lists duplicate file groups under a directory. */
export function DuplicatesDialog(props: { directory: string } & DialogProps) {
  const ctx = usePlugin<typeof definition>()
  const [groups, setGroups] = createSignal<{ hash: string; size: number; paths: string[] }[]>([])
  const [error, setError] = createSignal<string | undefined>(undefined)

  createEffect(() => {
    void ctx.client.rpc(Explorer).findDuplicates({ directory: props.directory }).then((result) => {
      const data = result as { groups: { hash: string; size: number; paths: string[] }[]; error?: string }
      setGroups(data.groups ?? [])
      setError(data.error)
    })
  })

  return (
    <div class="exp-duplicates">
      <h2>{ctx.t("duplicates.title")}</h2>
      <Show when={error()}>
        <p class="exp-viewer-warn">{error()}</p>
      </Show>
      <div class="exp-duplicates-list">
        <For each={groups()}>
          {(group) => (
            <div class="exp-duplicates-group">
              <div class="exp-duplicates-head">
                {formatSize(group.size)} · {group.paths.length}
                <button
                  type="button"
                  title={ctx.t("op.delete")}
                  onClick={() => {
                    void ctx.client.rpc(Explorer).fsDelete({ paths: group.paths }).then(() => {
                      setGroups((current) => current.filter((entry) => entry !== group))
                      ctx.toast.show({ title: ctx.t("op.delete") })
                    })
                  }}
                >
                  🗑
                </button>
                <button
                  type="button"
                  title={ctx.t("menu.moveTo")}
                  onClick={() => {
                    void ctx.dialogs.prompt({ title: ctx.t("menu.moveTo") }).then((destDir) => {
                      if (!destDir) return
                      void ctx.client.rpc(Explorer).fsMove({ sources: group.paths, destDir }).then(() => {
                        setGroups((current) => current.filter((entry) => entry !== group))
                        ctx.toast.show({ title: ctx.t("menu.moveTo") })
                      })
                    })
                  }}
                >
                  ✥
                </button>
              </div>
              <For each={group.paths}>
                {(path) => <div class="exp-duplicates-path">{path}</div>}
              </For>
            </div>
          )}
        </For>
        <Show when={groups().length === 0}>
          <div class="exp-duplicates-path">{ctx.t("duplicates.none")}</div>
        </Show>
      </div>
      <button type="button" onClick={() => props.onClose()}>
        {ctx.t("close")}
      </button>
    </div>
  )
}

/** Lists the recycle bin and restores items on demand. */
export function RecycleDialog(props: DialogProps) {
  const ctx = usePlugin<typeof definition>()
  const [entries, setEntries] = createSignal<{ name: string; size: number; deletedOn: string }[]>([])
  const [error, setError] = createSignal<string | undefined>(undefined)

  const load = () => {
    void ctx.client.rpc(Explorer).recycleList({}).then((result) => {
      const data = result as { entries: { name: string; size: number; deletedOn: string }[]; error?: string }
      setEntries(data.entries ?? [])
      setError(data.error)
    })
  }
  createEffect(load)

  const restore = (name: string) => {
    void ctx.client.rpc(Explorer).recycleRestore({ name }).then((result) => {
      const data = result as { ok: boolean; error?: string }
      if (!data.ok) ctx.toast.show({ title: data.error ?? "", variant: "error" })
      else load()
    })
  }

  return (
    <div class="exp-recycle">
      <h2>{ctx.t("recycle.title")}</h2>
      <Show when={error()}>
        <p class="exp-viewer-warn">{error()}</p>
      </Show>
      <div class="exp-recycle-list">
        <For each={entries()}>
          {(entry) => (
            <div class="exp-recycle-item">
              <span class="exp-recycle-name">{entry.name}</span>
              <span class="exp-recycle-size">{formatSize(entry.size)}</span>
              <button type="button" title={ctx.t("recycle.restore")} onClick={() => restore(entry.name)}>
                ↩
              </button>
            </div>
          )}
        </For>
        <Show when={entries().length === 0}>
          <div class="exp-recycle-item">{ctx.t("recycle.empty")}</div>
        </Show>
      </div>
      <button type="button" onClick={() => props.onClose()}>
        {ctx.t("close")}
      </button>
    </div>
  )
}

const OPEN_WITH_APPS = ["notepad", "code", "explorer"]

/** "Open with" dialog: common apps plus the configured external editor. */
export function OpenWithDialog(props: { path: string } & DialogProps) {
  const ctx = usePlugin<typeof definition>()
  const apps = () => [ctx.stores.prefs.value.editorApp, ...OPEN_WITH_APPS.filter((app) => app !== ctx.stores.prefs.value.editorApp)]

  const openWith = (editor: string) => {
    void ctx.client.rpc(Explorer).openInEditor({ path: props.path, editor }).then((result) => {
      const data = result as { ok: boolean; error?: string }
      if (!data.ok) ctx.toast.show({ title: data.error ?? "", variant: "error" })
    })
    props.onClose()
  }

  return (
    <div class="exp-openwith">
      <h2>{ctx.t("openwith.title")}</h2>
      <div class="exp-openwith-list">
        <For each={apps()}>
          {(app) => (
            <button type="button" class="exp-openwith-item" onClick={() => openWith(app)}>
              {app}
            </button>
          )}
        </For>
      </div>
      <button type="button" onClick={() => props.onClose()}>
        {ctx.t("close")}
      </button>
    </div>
  )
}

/** Export/import the preference store as JSON. */
export function PrefsIODialog(props: DialogProps) {
  const ctx = usePlugin<typeof definition>()
  const [text, setText] = createSignal(JSON.stringify(ctx.stores.prefs.value, null, 2))

  const doImport = () => {
    try {
      const parsed = JSON.parse(text()) as Record<string, unknown>
      ctx.stores.prefs.set({ ...defaultPrefs(), ...(parsed as Partial<Prefs>) })
      ctx.toast.show({ title: ctx.t("edit.saved") })
      props.onClose()
    } catch {
      ctx.toast.show({ title: ctx.t("json.invalid"), variant: "error" })
    }
  }

  const doExport = () => {
    void navigator.clipboard
      .writeText(text())
      .then(() => ctx.toast.show({ title: ctx.t("edit.copied") }))
      .catch(() => ctx.toast.show({ title: ctx.t("edit.copyFailed"), variant: "error" }))
  }

  return (
    <div class="exp-prefsio">
      <h2>{ctx.t("prefs.io.title")}</h2>
      <p>{ctx.t("prefs.io.desc")}</p>
      <textarea class="exp-prefsio-text" value={text()} onInput={(event) => setText(event.currentTarget.value)} />
      <div class="exp-prefsio-actions">
        <button type="button" onClick={doExport}>
          {ctx.t("prefs.export")}
        </button>
        <button type="button" onClick={doImport}>
          {ctx.t("prefs.import")}
        </button>
        <button type="button" onClick={() => props.onClose()}>
          {ctx.t("close")}
        </button>
      </div>
    </div>
  )
}

/** Lists the members of an archive and extracts it into a folder. */
export function ArchiveDialog(props: { path: string; destDir: string } & DialogProps) {
  const ctx = usePlugin<typeof definition>()
  const [entries, setEntries] = createSignal<string[]>([])
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [busy, setBusy] = createSignal(false)

  createEffect(() => {
    void ctx.client.rpc(Explorer).archiveList({ path: props.path }).then((result) => {
      const data = result as { entries: string[]; error?: string }
      setEntries(data.entries ?? [])
      setError(data.error)
    })
  })

  const extract = () => {
    setBusy(true)
    void ctx.client.rpc(Explorer).archiveExtract({ path: props.path, destDir: props.destDir }).then((result) => {
      const data = result as { ok: boolean; error?: string }
      if (!data.ok) ctx.toast.show({ title: data.error ?? "", variant: "error" })
      else ctx.toast.show({ title: ctx.t("archive.extracted", { dir: props.destDir }) })
      setBusy(false)
    })
  }

  return (
    <div class="exp-archive">
      <h2>{ctx.t("archive.title")}</h2>
      <Show when={error()}>
        <p class="exp-viewer-warn">{error()}</p>
      </Show>
      <div class="exp-archive-list">
        <For each={entries()}>
          {(entry) => <div class="exp-archive-entry">{entry}</div>}
        </For>
      </div>
      <div class="exp-archive-actions">
        <button type="button" disabled={busy()} onClick={extract}>
          {ctx.t("menu.archiveExtract")}
        </button>
        <button type="button" onClick={() => props.onClose()}>
          {ctx.t("close")}
        </button>
      </div>
    </div>
  )
}

/** The hotlist: favorite folders, pinned files and recent files. */
export function HotlistPanel(props: {
  onOpenDir: (path: string) => void
  onOpenFile: (path: string) => void
  onClose: () => void
}) {
  const ctx = usePlugin<typeof definition>()
  const prefs = () => ctx.stores.prefs.value

  const removeFavorite = (id: string) => {
    ctx.stores.prefs.update((draft) => {
      draft.favorites = draft.favorites.filter((favorite) => favorite.id !== id)
    })
  }

  const removePinned = (path: string) => {
    ctx.stores.prefs.update((draft) => {
      draft.pinnedFiles = draft.pinnedFiles.filter((entry) => entry !== path)
    })
  }

  return (
    <div class="exp-hotlist">
      <h2>{ctx.t("hotlist.title")}</h2>
      <div class="exp-hotlist-section">
        <h3>{ctx.t("hotlist.favorites")}</h3>
        <For each={prefs().favorites}>
          {(favorite) => (
            <span class="exp-hotlist-row">
              <button type="button" class="exp-hotlist-item" onClick={() => { props.onClose(); props.onOpenDir(favorite.path) }}>
                {favorite.name}
              </button>
              <button type="button" class="exp-hotlist-remove" aria-label="remove" onClick={() => removeFavorite(favorite.id)}>
                ×
              </button>
            </span>
          )}
        </For>
      </div>
      <div class="exp-hotlist-section">
        <h3>{ctx.t("hotlist.pinned")}</h3>
        <For each={prefs().pinnedFiles ?? []}>
          {(path) => (
            <span class="exp-hotlist-row">
              <button type="button" class="exp-hotlist-item" onClick={() => { props.onClose(); props.onOpenFile(path) }}>
                {path.split(/[\\/]/).pop()}
              </button>
              <button type="button" class="exp-hotlist-remove" aria-label="remove" onClick={() => removePinned(path)}>
                ×
              </button>
            </span>
          )}
        </For>
      </div>
      <div class="exp-hotlist-section">
        <h3>{ctx.t("hotlist.recent")}</h3>
        <For each={prefs().recentFiles.slice(0, 8)}>
          {(path) => (
            <button type="button" class="exp-hotlist-item" onClick={() => { props.onClose(); props.onOpenFile(path) }}>
              {path.split(/[\\/]/).pop()}
            </button>
          )}
        </For>
      </div>
      <Show when={prefs().favorites.length === 0 && (prefs().pinnedFiles ?? []).length === 0 && prefs().recentFiles.length === 0}>
        <div class="exp-hotlist-item">{ctx.t("hotlist.empty")}</div>
      </Show>
    </div>
  )
}

