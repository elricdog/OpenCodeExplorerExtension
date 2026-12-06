import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { createKeyed, usePlugin, type IconName, type MountedSession, type PanelTab, type SessionScreen } from "@opencode/plugin/gui"
import { Changes } from "@opencode/plugin/gui/review"
import { type FsReadTextResult, type FsStatResult, type GitCommit } from "../../rpc.js"
import {
  basenameOf,
  formatBytes,
  openInViewer,
  pathFromViewerTabId,
  relativeToRoot,
  toSlash,
  type ViewerLayout,
} from "../opener.js"
import { consumeLine, pendingLine, requestExplorerPath, requestSearch, setSplitEnabled, setSplitPartner, splitEnabled, splitPartner } from "../bus.js"
import { definition } from "../definition.js"
import { kindLabel, kindOf, mimeOf, type ViewerKind } from "./kind.js"
import { base64ToBytes, bytesToBlobUrl, toolsRpc } from "./load.js"
import { languageOf } from "./highlight.js"
import { DiffView, type DiffViewState } from "./diff.js"
import { ImageViewer } from "./image.js"
import { CodeViewer } from "./code.js"
import { MarkdownViewer } from "./markdown.js"
import { BinaryViewer } from "./binary.js"
import { CsvViewer } from "./table.js"
import { MediaViewer, type MediaKind } from "./media.js"
import { JsonViewer } from "./json.js"
import { FontViewer } from "./font.js"
import { OfficeViewer } from "./office.js"
import { ZipViewer } from "./zip.js"

const MAX_IMAGE_BYTES = 16 * 1024 * 1024
const MAX_MEDIA_BYTES = 16 * 1024 * 1024
const MAX_TEXT_BYTES = 4 * 1024 * 1024
const MAX_FONT_BYTES = 8 * 1024 * 1024
const MAX_OFFICE_BYTES = 16 * 1024 * 1024

/** Amplada del panell lateral abans d'entrar en vista dividida (per restaurar-la). */
let widthBeforeSplit: number | undefined

type LoadedContent =
  | { kind: "bytes"; url: string; mime: string }
  | { kind: "text"; result: FsReadTextResult }
  | { kind: "binary" }

function kindIcon(kind: ViewerKind): IconName {
  switch (kind) {
    case "image": return "photo"
    case "svg": return "outline-photo"
    case "video": return "outline-video"
    case "audio": return "waveform"
    case "pdf": return "file-document"
    case "html": return "globe"
    case "markdown": return "outline-text"
    case "csv": return "grid-plus"
    case "json": return "code-lines"
    case "font": return "text-wrap"
    case "office": return "file-document"
    case "zip": return "archive"
    case "code": return "code"
    case "binary": return "cube"
    default: return "file-document"
  }
}

function mediaKindOf(kind: ViewerKind): MediaKind | undefined {
  return kind === "video" || kind === "audio" || kind === "pdf" || kind === "html" ? kind : undefined
}

/** Host de la pestanya del panell: llegeix la ruta de l'id de pestanya i munta la vista. */
export function ViewerHost(props: { tab: PanelTab; session: MountedSession; screen: SessionScreen }) {
  const path = createMemo(() => pathFromViewerTabId(props.tab.id))
  return (
    <Show when={path()} keyed>
      {(target) => <ViewerView path={target} session={props.session} screen={props.screen} />}
    </Show>
  )
}

export function ViewerView(props: { path: string; session: MountedSession; screen: SessionScreen }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const rpc = toolsRpc(ctx.client)

  const [stat, setStat] = createSignal<FsStatResult | undefined>()
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<string | undefined>()
  const [content, setContent] = createSignal<LoadedContent | undefined>()
  const [refreshTick, setRefreshTick] = createSignal(0)
  const [focusTarget, setFocusTarget] = createSignal<{ line: number; nonce: number } | undefined>()
  const [switcherOpen, setSwitcherOpen] = createSignal(false)

  const prefs = () => ctx.stores.prefs.value

  const kind = createMemo(() => kindOf(props.path))
  const name = createMemo(() => basenameOf(props.path))
  const workspacePath = createMemo(() => relativeToRoot(props.screen.file.root, props.path))
  const metaText = createMemo(() => {
    const current = stat()
    if (!current) return ""
    const modified = current.mtimeMs ? new Date(current.mtimeMs).toLocaleString(ctx.locale.locale()) : ""
    return modified ? `${formatBytes(current.size, ctx.locale.locale())} · ${modified}` : formatBytes(current.size, ctx.locale.locale())
  })

  let blobUrl: string | undefined
  let generation = 0

  const rememberRecent = (path: string) => {
    ctx.stores.prefs.update((draft) => {
      const next = [path, ...draft.recentFiles.filter((entry) => entry !== path)]
      draft.recentFiles = next.slice(0, 20)
    })
  }

  const load = async () => {
    const current = ++generation
    setLoading(true)
    setLoadError(undefined)
    setContent(undefined)
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl)
      blobUrl = undefined
    }
    try {
      const stats = await rpc.fsStat({ path: props.path })
      if (current !== generation) return
      if (stats.error || !stats.isFile) {
        setLoadError(stats.error ?? ctx.t("viewer.notFile"))
        setLoading(false)
        return
      }
      setStat(stats)
      rememberRecent(props.path)

      const target = kind()
      if (target === "binary" || target === "zip") {
        setContent({ kind: "binary" })
        setLoading(false)
        return
      }

      if (target === "image" || target === "svg" || target === "font" || target === "office" || mediaKindOf(target)) {
        const limit =
          target === "image" || target === "svg"
            ? MAX_IMAGE_BYTES
            : target === "font"
              ? MAX_FONT_BYTES
              : target === "office"
                ? MAX_OFFICE_BYTES
                : MAX_MEDIA_BYTES
        if (stats.size > limit) {
          setLoadError(ctx.t("viewer.tooLarge", { size: formatBytes(limit, ctx.locale.locale()) }))
          setLoading(false)
          return
        }
        const result = await rpc.fsReadBytes({ path: props.path, maxBytes: limit })
        if (current !== generation) return
        if (result.error) {
          setLoadError(result.error)
          setLoading(false)
          return
        }
        const bytes = base64ToBytes(result.data)
        const mime = mimeOf(props.path, target)
        blobUrl = bytesToBlobUrl(bytes, mime)
        setContent({ kind: "bytes", url: blobUrl, mime })
        setLoading(false)
        return
      }

      // markdown, csv, code i desconeguts: prova de text.
      const result = await rpc.fsReadText({ path: props.path, maxBytes: MAX_TEXT_BYTES })
      if (current !== generation) return
      if (result.error) {
        setLoadError(result.error)
        setLoading(false)
        return
      }
      if (result.encoding === "binary") {
        setContent({ kind: "binary" })
        setLoading(false)
        return
      }
      const text = result.text.split("\r\n").join("\n")
      setContent({ kind: "text", result: { ...result, text } })
      setLoading(false)
    } catch (cause) {
      if (current !== generation) return
      setLoadError(cause instanceof Error ? cause.message : String(cause))
      setLoading(false)
    }
  }

  createEffect(() => {
    props.path
    refreshTick()
    void load()
  })

  // Line-focus requests (open_file events, search results…).
  createEffect(() => {
    pendingLine()
    const line = consumeLine(props.path)
    if (line !== undefined) setFocusTarget({ line, nonce: Date.now() })
  })

  onCleanup(() => {
    generation += 1
    if (blobUrl) URL.revokeObjectURL(blobUrl)
  })

  // --- Breadcrumbs, tab switcher and pins. ---
  const viewerCtx = () => ctx as unknown as { id: string; layout: ViewerLayout }

  const gotoFolder = (folder: string) => {
    requestExplorerPath(folder, props.session.id)
    ctx.layout.open(`${ctx.id}:explorer`, props.session, { tab: "select", background: true })
  }

  const breadcrumbSegments = createMemo(() => {
    const normalized = toSlash(props.path)
    const segments: Array<{ label: string; path: string; last: boolean }> = []
    const driveMatch = /^([A-Za-z]):/.exec(normalized)
    let rest = normalized
    let current = ""
    if (driveMatch) {
      segments.push({ label: `${driveMatch[1]}:`, path: `${driveMatch[1]}:/`, last: false })
      rest = normalized.slice(driveMatch[0].length)
      current = `${driveMatch[1]}:/`
    } else if (normalized.startsWith("/")) {
      segments.push({ label: "/", path: "/", last: false })
      rest = normalized.slice(1)
      current = "/"
    }
    const parts = rest.split("/").filter((part) => part !== "")
    parts.forEach((part, index) => {
      current = current.endsWith("/") ? `${current}${part}` : `${current}/${part}`
      segments.push({ label: part, path: current, last: index === parts.length - 1 })
    })
    if (parts.length === 0 && segments.length > 0) {
      segments[segments.length - 1].last = true
    }
    if (segments.length === 0) segments.push({ label: normalized, path: normalized, last: true })
    return segments
  })

  const openViewerTabs = createMemo(() => {
    const stored = ctx.layout.stored(props.session) ?? []
    const prefix = `${ctx.id}:`
    return stored
      .map((key) => (key.startsWith(prefix) ? key.slice(prefix.length) : key))
      .filter((id) => id.startsWith("view:"))
      .map((id) => ({ id, path: pathFromViewerTabId(id) ?? "" }))
      .filter((tab) => tab.path !== "")
  })

  const currentTabIndex = createMemo(() => openViewerTabs().findIndex((tab) => tab.path === props.path))

  const switchTab = (delta: number) => {
    const list = openViewerTabs()
    const index = currentTabIndex()
    if (list.length < 2 || index < 0) return
    const next = list[(index + delta + list.length) % list.length]
    openInViewer(viewerCtx(), next.path, props.session, { tab: "select" })
  }

  const isPinned = () => prefs().pinnedFiles.includes(props.path)

  const togglePin = () => {
    ctx.stores.prefs.update((draft) => {
      draft.pinnedFiles = isPinned()
        ? draft.pinnedFiles.filter((entry) => entry !== props.path)
        : [...draft.pinnedFiles, props.path]
    })
  }

  // --- Diff contra HEAD / historial git / referències. ---
  const changes = ctx.use(Changes)
  createKeyed(changes, (live) => onCleanup(live.watch(props.screen, "tree")))

  const changeKinds = createMemo(() => {
    const live = changes()
    return live.status === "active" ? live.value.kinds(props.session) : undefined
  })

  /** El fitxer actual té canvis sincreats? (contracte Changes; camins relatius normalitzats). */
  const fileChanged = createMemo(() => {
    const relative = workspacePath()
    if (!relative) return false
    const kinds = changeKinds()
    if (!kinds) return false
    if (kinds.has(relative)) return true
    const lower = relative.toLowerCase()
    for (const key of kinds.keys()) {
      if (key.toLowerCase() === lower) return true
    }
    return false
  })

  /** Els visualitzadors basats en text tenen diff, historial i referències. */
  const textLike = createMemo(() => {
    const current = kind()
    return (
      current !== "image" &&
      current !== "svg" &&
      current !== "video" &&
      current !== "audio" &&
      current !== "pdf" &&
      current !== "font" &&
      current !== "office" &&
      current !== "zip" &&
      current !== "binary"
    )
  })

  const [diffMode, setDiffMode] = createSignal<"off" | "unified" | "split">("off")
  const [diffBase, setDiffBase] = createSignal<string | undefined>()
  const [comparePath, setComparePath] = createSignal<string | undefined>()
  const [diffState, setDiffState] = createSignal<DiffViewState>({
    loading: false,
    text: "",
    untracked: false,
    truncated: false,
  })

  const loadDiff = async () => {
    const base = diffBase()
    const other = comparePath()
    setDiffState({ loading: true, text: "", untracked: false, truncated: false })
    try {
      const result = await rpc.gitDiff({
        path: props.path,
        ...(other ? { otherPath: other } : base ? { base } : {}),
      })
      setDiffState({
        loading: false,
        error: result.error,
        text: result.diff ?? "",
        untracked: result.untracked ?? false,
        truncated: result.truncated ?? false,
      })
    } catch (cause) {
      setDiffState({
        loading: false,
        error: cause instanceof Error ? cause.message : String(cause),
        text: "",
        untracked: false,
        truncated: false,
      })
    }
  }

  createEffect(() => {
    if (diffMode() === "off") return
    diffBase()
    comparePath()
    props.path
    void loadDiff()
  })

  const [historyOpen, setHistoryOpen] = createSignal(false)
  const [historyState, setHistoryState] = createSignal<{
    loading: boolean
    error?: string
    commits: GitCommit[]
  }>({ loading: false, commits: [] })

  const loadHistory = async () => {
    setHistoryState({ loading: true, commits: [] })
    try {
      const result = await rpc.gitFileHistory({ path: props.path })
      setHistoryState({ loading: false, error: result.error, commits: result.commits ?? [] })
    } catch (cause) {
      setHistoryState({ loading: false, error: cause instanceof Error ? cause.message : String(cause), commits: [] })
    }
  }

  const toggleHistory = () => {
    const next = !historyOpen()
    setHistoryOpen(next)
    if (next && !historyState().loading && historyState().commits.length === 0 && !historyState().error) {
      void loadHistory()
    }
  }

  const pickCommit = (hash: string) => {
    setHistoryOpen(false)
    setComparePath(undefined)
    setDiffBase(hash)
    setDiffMode("unified")
  }

  // --- Comparació amb un segon fitxer (git diff --no-index). ---
  const compareWith = async () => {
    if (!ctx.desktop) return
    const picked = await ctx.desktop.pick({ multiple: false, title: ctx.t("viewer.compareWith") })
    const target = picked[0]
    if (!target || target === props.path) return
    setComparePath(target)
    setDiffMode("unified")
  }

  // --- Vista dividida: dos visualitzadors al costat (panell més ample). ---
  const toggleSplit = async () => {
    if (splitEnabled()) {
      setSplitEnabled(false)
      if (widthBeforeSplit !== undefined) {
        ctx.layout.side.resize("viewer", widthBeforeSplit)
        widthBeforeSplit = undefined
      }
      return
    }
    if (!ctx.desktop) return
    const picked = await ctx.desktop.pick({ multiple: false, title: ctx.t("viewer.splitPick") })
    const partner = picked[0]
    if (!partner || partner === props.path) return
    widthBeforeSplit = ctx.layout.side.width("viewer") ?? 720
    setSplitPartner(partner)
    setSplitEnabled(true)
    ctx.layout.side.resize("viewer", Math.min(1600, Math.max(1000, widthBeforeSplit + 480)))
  }

  const formatCommitDate = (value: string) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString(ctx.locale.locale())
  }

  const findReferences = () => {
    const stem = basenameOf(props.path).replace(/\.[^.]+$/, "")
    if (!stem) return
    requestSearch(stem, props.session.id)
    ctx.layout.open(`${ctx.id}:search`, props.session, { tab: "select", background: true })
  }

  // Close the switcher/history dropdowns on outside clicks.
  onMount(() => {
    const onDocumentClick = (event: Event) => {
      const target = event.target as HTMLElement | null
      if (target && typeof target.closest === "function" && target.closest(".pt-switcher-wrap")) return
      setSwitcherOpen(false)
      setHistoryOpen(false)
    }
    document.addEventListener("click", onDocumentClick)
    onCleanup(() => document.removeEventListener("click", onDocumentClick))
  })

  const openNative = () => {
    const relative = workspacePath()
    if (relative) ctx.layout.open(`file:${relative}`, props.session)
  }

  const launchDefault = () => {
    if (!ctx.desktop) return
    ctx.desktop.launch(props.path).catch(() => {
      ctx.toast.show({ title: ctx.t("toast.launchFailed") })
    })
  }

  const launchEditor = () => {
    const app = ctx.stores.prefs.value.editorApp.trim()
    if (!ctx.desktop || !app) return
    ctx.desktop.launch(props.path, app).catch(() => {
      ctx.toast.show({ title: ctx.t("toast.launchFailed") })
    })
  }

  const reveal = () => {
    if (!ctx.desktop) return
    void ctx.desktop.reveal(props.path).then((ok) => {
      if (!ok) ctx.toast.show({ title: ctx.t("toast.revealFailed") })
    })
  }

  const copyPath = () => {
    void ctx.system.copy(props.path).then(() => {
      ctx.toast.show({ title: ctx.t("toast.copied") })
    })
  }

  return (
    <div class="pt-viewer" classList={{ "pt-dark": ctx.appearance.mode() === "dark" }}>
      <div class="pt-toolbar">
        <span class="pt-viewer-icon">
          <ui.Icon name={kindIcon(kind())} size="small" />
        </span>
        <span class="pt-viewer-name" title={props.path}>
          {name()}
        </span>
        <span class="pt-viewer-badge">{kindLabel(kind())}</span>
        <Show when={metaText()}>
          <span class="pt-viewer-meta">{metaText()}</span>
        </Show>
        <span class="pt-gap" />
        <ui.Tooltip value={ctx.t("viewer.previousTab")}>
          <ui.IconButton
            icon="outline-arrow-left"
            label={ctx.t("viewer.previousTab")}
            disabled={openViewerTabs().length < 2}
            onClick={() => switchTab(-1)}
          />
        </ui.Tooltip>
        <div class="pt-fav-wrap pt-switcher-wrap">
          <ui.Tooltip value={ctx.t("viewer.switcher")}>
            <ui.IconButton
              icon="bullet-list"
              label={ctx.t("viewer.switcher")}
              pressed={switcherOpen()}
              onClick={() => setSwitcherOpen((value) => !value)}
            />
          </ui.Tooltip>
          <Show when={switcherOpen()}>
            <div class="pt-fav-menu pt-switcher-menu" classList={{ "pt-menu-dark": ctx.appearance.mode() === "dark" }}>
              <For each={openViewerTabs()}>
                {(tab) => (
                  <button
                    class="pt-menu-item"
                    classList={{ "pt-selected": tab.path === props.path }}
                    title={tab.path}
                    onClick={() => {
                      setSwitcherOpen(false)
                      openInViewer(viewerCtx(), tab.path, props.session, { tab: "select" })
                    }}
                  >
                    <ui.Icon name="file-document" size="small" />
                    <span class="pt-fav-name">{basenameOf(tab.path)}</span>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
        <ui.Tooltip value={ctx.t("viewer.nextTab")}>
          <ui.IconButton
            icon="outline-arrow-right"
            label={ctx.t("viewer.nextTab")}
            disabled={openViewerTabs().length < 2}
            onClick={() => switchTab(1)}
          />
        </ui.Tooltip>
        <Show when={fileChanged()}>
          <ui.Tooltip value={ctx.t(diffMode() === "off" ? "viewer.diff" : "viewer.diffHide")}>
            <ui.IconButton
              icon="review"
              label={ctx.t(diffMode() === "off" ? "viewer.diff" : "viewer.diffHide")}
              pressed={diffMode() !== "off"}
              onClick={() => {
                if (diffMode() === "off") {
                  setComparePath(undefined)
                  setDiffMode("unified")
                } else {
                  setDiffMode("off")
                }
              }}
            />
          </ui.Tooltip>
        </Show>
        <Show when={textLike()}>
          <ui.Tooltip value={ctx.t("viewer.compareWith")}>
            <ui.IconButton
              icon="fork"
              label={ctx.t("viewer.compareWith")}
              pressed={comparePath() !== undefined}
              onClick={() => void compareWith()}
            />
          </ui.Tooltip>
          <div class="pt-fav-wrap pt-switcher-wrap">
            <ui.Tooltip value={ctx.t("viewer.history")}>
              <ui.IconButton
                icon="clock"
                label={ctx.t("viewer.history")}
                pressed={historyOpen()}
                onClick={toggleHistory}
              />
            </ui.Tooltip>
            <Show when={historyOpen()}>
              <div
                class="pt-fav-menu pt-switcher-menu pt-history-menu"
                classList={{ "pt-menu-dark": ctx.appearance.mode() === "dark" }}
              >
                <Show when={historyState().loading}>
                  <div class="pt-history-status">{ctx.t("viewer.loading")}</div>
                </Show>
                <Show when={!historyState().loading && historyState().error}>
                  <div class="pt-history-status">{historyState().error || ctx.t("viewer.historyLoadError")}</div>
                </Show>
                <Show when={!historyState().loading && !historyState().error && historyState().commits.length === 0}>
                  <div class="pt-history-status">{ctx.t("viewer.historyEmpty")}</div>
                </Show>
                <button
                  class="pt-menu-item"
                  classList={{ "pt-selected": diffBase() === undefined && comparePath() === undefined && diffMode() !== "off" }}
                  onClick={() => {
                    setHistoryOpen(false)
                    setComparePath(undefined)
                    setDiffBase(undefined)
                    setDiffMode("unified")
                  }}
                >
                  <ui.Icon name="branch" size="small" />
                  <span class="pt-fav-name">{ctx.t("viewer.historyHead")}</span>
                </button>
                <For each={historyState().commits}>
                  {(commit) => (
                    <button
                      class="pt-menu-item pt-history-item"
                      classList={{ "pt-selected": diffBase() === commit.hash }}
                      title={`${commit.hash}\n${commit.author}\n${formatCommitDate(commit.date)}`}
                      onClick={() => pickCommit(commit.hash)}
                    >
                      <span class="pt-history-hash">{commit.hash.slice(0, 7)}</span>
                      <span class="pt-fav-name">{commit.subject}</span>
                      <span class="pt-history-date">{formatCommitDate(commit.date)}</span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>
          <ui.Tooltip value={ctx.t("viewer.findReferences")}>
            <ui.IconButton
              icon="magnifying-glass-menu"
              label={ctx.t("viewer.findReferences")}
              onClick={findReferences}
            />
          </ui.Tooltip>
        </Show>
        <ui.Tooltip value={ctx.t(splitEnabled() ? "viewer.splitOff" : "viewer.splitOn")}>
          <ui.IconButton
            icon="layout-right"
            label={ctx.t(splitEnabled() ? "viewer.splitOff" : "viewer.splitOn")}
            pressed={splitEnabled()}
            onClick={() => void toggleSplit()}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("refresh")}>
          <ui.IconButton icon="refresh" label={ctx.t("refresh")} onClick={() => setRefreshTick((tick) => tick + 1)} />
        </ui.Tooltip>
        <Show when={workspacePath()}>
          <ui.Tooltip value={ctx.t("viewer.openNative")}>
            <ui.IconButton icon="open-file" label={ctx.t("viewer.openNative")} onClick={openNative} />
          </ui.Tooltip>
        </Show>
        <ui.Tooltip value={ctx.t("menu.openDefault")}>
          <ui.IconButton icon="square-arrow-top-right" label={ctx.t("menu.openDefault")} onClick={launchDefault} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("menu.openEditor")}>
          <ui.IconButton icon="code" label={ctx.t("menu.openEditor")} onClick={launchEditor} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("menu.reveal")}>
          <ui.IconButton icon="folder" label={ctx.t("menu.reveal")} onClick={reveal} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("menu.copyPath")}>
          <ui.IconButton icon="copy" label={ctx.t("menu.copyPath")} onClick={copyPath} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t(isPinned() ? "pin.remove" : "pin.add")}>
          <ui.IconButton
            icon="pin"
            label={ctx.t(isPinned() ? "pin.remove" : "pin.add")}
            pressed={isPinned()}
            onClick={togglePin}
          />
        </ui.Tooltip>
      </div>
      <div class="pt-breadcrumbs">
        <For each={breadcrumbSegments()}>
          {(segment, index) => (
            <>
              <Show when={index() > 0}>
                <span class="pt-crumb-sep">/</span>
              </Show>
              <Show
                when={segment.last}
                fallback={
                  <button class="pt-crumb" title={segment.path} onClick={() => gotoFolder(segment.path)}>
                    {segment.label}
                  </button>
                }
              >
                <span class="pt-crumb pt-crumb-current" title={segment.path}>
                  {segment.label}
                </span>
              </Show>
            </>
          )}
        </For>
      </div>
      <div class="pt-viewer-body">
        <Show when={diffMode() !== "off"}>
          <DiffView
            mode={diffMode() === "split" ? "split" : "unified"}
            state={diffState()}
            base={diffBase()}
            baseText={comparePath() ? basenameOf(comparePath()!) : undefined}
            onToggleMode={() => setDiffMode(diffMode() === "unified" ? "split" : "unified")}
            onRetry={() => void loadDiff()}
          />
        </Show>
        <Show when={diffMode() === "off"}>
          <Show when={loading()}>
            <div class="pt-loading">
              <ui.Loader size="large" />
            </div>
          </Show>
          <Show when={!loading() && loadError()}>
            <div class="pt-viewer-error">
              <span>{loadError()}</span>
              <ui.Button size="small" onClick={() => setRefreshTick((tick) => tick + 1)}>
                {ctx.t("viewer.retry")}
              </ui.Button>
              <Show when={workspacePath()}>
                <ui.Button size="small" onClick={openNative}>
                  {ctx.t("viewer.openNative")}
                </ui.Button>
              </Show>
            </div>
          </Show>
          <Show when={!loading() && !loadError() && content()}>
            <ViewerContent
              content={content()!}
              kind={kind()}
              path={props.path}
              size={stat()?.size ?? 0}
              mtimeMs={stat()?.mtimeMs}
              session={props.session}
              focusTarget={focusTarget()}
            />
          </Show>
        </Show>
      </div>
    </div>
  )
}

function ViewerContent(props: {
  content: LoadedContent
  kind: ViewerKind
  path: string
  size: number
  mtimeMs?: number
  session: MountedSession
  focusTarget?: { line: number; nonce: number }
}) {
  const content = props.content

  if (props.kind === "zip") {
    return <ZipViewer path={props.path} size={props.size} mtimeMs={props.mtimeMs} />
  }

  if (content.kind === "binary") {
    return <BinaryViewer path={props.path} size={props.size} mtimeMs={props.mtimeMs} />
  }

  if (content.kind === "text") {
    const result = content.result
    if (props.kind === "markdown") {
      return <MarkdownViewer text={result.text} path={props.path} session={props.session} />
    }
    if (props.kind === "csv") {
      return <CsvViewer text={result.text} path={props.path} />
    }
    if (props.kind === "json") {
      return <JsonViewer text={result.text} path={props.path} session={props.session} />
    }
    return (
      <CodeViewer
        text={result.text}
        path={props.path}
        language={languageOf(props.path)}
        encoding={result.encoding}
        size={result.size}
        truncated={result.truncated}
        session={props.session}
        focusTarget={props.focusTarget}
      />
    )
  }

  if (props.kind === "font") {
    return <FontViewer url={content.url} name={basenameOf(props.path)} size={props.size} />
  }

  if (props.kind === "office") {
    return <OfficeViewer url={content.url} name={basenameOf(props.path)} />
  }

  if (props.kind === "image" || props.kind === "svg") {
    return <ImageViewer url={content.url} name={basenameOf(props.path)} size={props.size} mime={content.mime} />
  }

  const media = mediaKindOf(props.kind)
  if (media) {
    return (
      <MediaViewer
        url={content.url}
        kind={media}
        name={basenameOf(props.path)}
        size={props.size}
        mime={content.mime}
      />
    )
  }

  return <div class="pt-empty" />
}
