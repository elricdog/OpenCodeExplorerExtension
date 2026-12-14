import { render } from "solid-js/web"
import { createSignal } from "solid-js"
import { setMockCtx } from "./mock-gui.js"
import { definition } from "../src/gui/definition.js"
import { ManagerView } from "../src/gui/manager.js"

const EN = (definition as { i18n: { en: Record<string, string> } }).i18n.en
import { ViewerHost } from "../src/gui/viewer/index.js"
import { viewerPathOf } from "../src/gui/paths.js"
import "../src/gui/styles.css"

const MTIME = 1700000000000
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAF0lEQVR4nGP8z8DwnwEPYMInOWcAAAAASUVORK5CYII="

interface VNode {
  type: "file" | "dir"
  text?: string
  b64?: string
  mtime: number
  children?: string[]
}

const tree: Record<string, VNode> = {
  "C:/": { type: "dir", mtime: MTIME, children: ["proj"] },
  "C:/proj": { type: "dir", mtime: MTIME, children: ["docs", "readme.md", "data.csv", "config.json", "image.png", "sample.bin", "notes.txt", "archive.zip"] },
  "C:/proj/docs": { type: "dir", mtime: MTIME, children: ["inner.txt", "sub"] },
  "C:/proj/docs/sub": { type: "dir", mtime: MTIME, children: ["deep.txt"] },
  "C:/proj/docs/inner.txt": { type: "file", text: "hello docs\n", mtime: MTIME },
  "C:/proj/docs/sub/deep.txt": { type: "file", text: "deep\n", mtime: MTIME },
  "C:/proj/readme.md": { type: "file", text: "# Readme\n\nSome **markdown**.\n\n## Install\n\nSteps here.\n\n## Usage\n\nMore here.\n\n### Details\n\nFiner still.\n", mtime: MTIME },
  "C:/proj/data.csv": { type: "file", text: "a,b,c\n1,2,3\n4,5,6\n", mtime: MTIME },
  "C:/proj/config.json": { type: "file", text: '{\n  "alpha": 1,\n  "beta": 2\n}\n', mtime: MTIME },
  "C:/proj/image.png": { type: "file", b64: PNG, mtime: MTIME },
  "C:/proj/sample.bin": { type: "file", b64: "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVpbXF1eX2BhYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5entoMCsxNDU2Nzg5", mtime: MTIME },
  "C:/proj/notes.txt": { type: "file", text: "todo things\n", mtime: MTIME },
  "C:/proj/archive.zip": { type: "file", b64: "", mtime: MTIME },
}

const sizeOf = (node: VNode): number => (node.b64 ? Math.floor((node.b64.length * 3) / 4) : (node.text?.length ?? 0))

const rpcImpl: Record<string, (input: Record<string, unknown>) => unknown> = {
  fsList: (input) => {
    let path = String(input.path ?? "")
    if (!path) return { entries: [{ name: "C:", path: "C:\\", type: "directory", hidden: false }], parent: "", home: "C:/home", truncated: false }
    // Normalise a bare drive ("C:"/"C:\") to the root "C:/".
    path = path.replace(/^[A-Za-z]:\\?$/, (m) => `${m[0]}:/`)
    const node = tree[path]
    if (!node || node.type !== "dir") return { entries: [], parent: "", home: "C:/home", truncated: false, error: "Directory not found." }
    const entries = (node.children ?? []).map((name) => {
      const child = tree[`${path}/${name}`]
      return { name, path: `${path}/${name}`, type: child?.type === "dir" ? "directory" : "file", hidden: name.startsWith(".") }
    })
    const parentRaw = path.split("/").slice(0, -1).join("/") || ""
    const parentNorm = /^[A-Za-z]:$/.test(parentRaw) ? `${parentRaw}/` : parentRaw
    const parent = parentNorm === path ? "" : parentNorm
    return { entries, parent, home: "C:/home", truncated: false }
  },
  fsTree: (input) => {
    const path = String(input.path ?? "")
    const entries: { name: string; path: string; type: "file" | "directory"; hidden: boolean; depth: number }[] = []
    const walk = (dir: string, depth: number) => {
      const node = tree[dir]
      for (const name of node?.children ?? []) {
        const childPath = `${dir}/${name}`
        const child = tree[childPath]
        entries.push({ name, path: childPath, type: child?.type === "dir" ? "directory" : "file", hidden: name.startsWith("."), depth })
        if (child?.type === "dir" && depth + 1 < 3) walk(childPath, depth + 1)
      }
    }
    walk(path, 0)
    return { entries }
  },
  fsDetails: (input) => ({
    entries: (input.paths as string[]).map((path) => {
      const node = tree[path]
      return { path, size: node ? sizeOf(node) : 0, mtimeMs: node?.mtime ?? 0, birthtimeMs: MTIME, readonly: false, isFile: node?.type === "file", isDirectory: node?.type === "dir" }
    }),
  }),
  fsStat: (input) => {
    const node = tree[String(input.path ?? "")]
    return { size: node ? sizeOf(node) : 0, mtimeMs: node?.mtime ?? 0, isFile: node?.type === "file", isDirectory: node?.type === "dir" }
  },
  fsReadText: (input) => {
    const node = tree[String(input.path ?? "")]
    return { text: node?.text ?? "", encoding: "utf-8", size: node ? sizeOf(node) : 0, truncated: false }
  },
  fsReadBytes: (input) => {
    const node = tree[String(input.path ?? "")]
    const data = node?.b64 ?? btoa(node?.text ?? "")
    return { data, size: node ? sizeOf(node) : 0, start: 0, end: data.length }
  },
  gitStatus: () => ({ changes: [{ path: "C:/proj/readme.md", status: "modified" }, { path: "C:/proj/notes.txt", status: "untracked" }] }),
  diskFree: () => ({ free: 123456789012, total: 512000000000 }),
  fsCopy: () => ({ results: [{ path: "C:/proj/readme.md", ok: true }] }),
  fsMove: () => ({ results: [{ path: "C:/proj/readme.md", ok: true }] }),
  fsDelete: (input) => ({ results: (input.paths as string[]).map((path) => ({ path, ok: true })) }),
  fsMkdir: () => ({ ok: true }),
  fsRename: () => ({ ok: true, newPath: "C:/proj/x.txt" }),
  fsWriteText: () => ({ ok: true }),
  fsWriteBytes: () => ({ ok: true }),
  replaceInFiles: () => ({ results: [{ path: "C:/proj/readme.md", relative: "readme.md", count: 1, preview: ["markdown"] }], scanned: 3, truncated: false }),
  dirSize: () => ({ size: 12345, files: 4, truncated: false }),
  findDuplicates: () => ({ groups: [{ hash: "abc", size: 12, paths: ["C:/proj/a.txt", "C:/proj/b.txt"] }], scanned: 4, truncated: false }),
  archiveList: () => ({ entries: ["inner.txt", "sub/deep.txt"] }),
  archiveExtract: () => ({ ok: true }),
  recycleList: () => ({ entries: [{ name: "old.txt", size: 12, deletedOn: "2026-12-01" }] }),
  recycleRestore: () => ({ ok: true }),
  gitStage: () => ({ ok: true }),
  checkUpdate: () => ({ behind: 0, justUpdated: false, autoUpdate: true, version: "1.3.1" }),
  applyUpdate: () => ({ ok: true, updated: false, behind: 0 }),
  setAutoUpdate: () => ({ ok: true, autoUpdate: true }),
  setArchivePassword: () => ({ ok: true }),
  archiveAdd: () => ({ ok: true }),
  archiveRemove: () => ({ ok: true }),
  gitDiff: () => ({ diff: "--- a/readme.md\n+++ b/readme.md\n@@\n-Some text\n+Some **markdown**.\n" }),
  shellOpen: () => ({ ok: true }),
  showInExplorer: () => ({ ok: true }),
  openInEditor: () => ({ ok: true }),
  log: () => ({ ok: true }),
}

function buildCtx() {
  const [prefsValue, setPrefsValue] = createSignal<Record<string, unknown>>({
    showHidden: false,
    editorApp: "code",
    homePath: "",
    recentFiles: ["C:/proj/notes.txt"],
    pinnedFiles: [],
    favorites: [{ id: "proj", name: "proj", path: "C:/proj" }],
    viewerFontSize: 13,
    viewerWrap: false,
    useRecycleBin: false,
    paneSort: {},
    paneFilterHistory: {},
    paneCursor: {},
    lastSearch: "",
    lastPaths: {},
    autoRefresh: false,
    syncPanes: false,
    paneMode: {},
  })
  const [viewerPath, setViewerPath] = createSignal("C:/proj/readme.md")
  const [toasts, setToasts] = createSignal<string[]>([])
  const session = { id: "ses_1", directory: "C:/proj" }
  const ctx = {
    id: "explorer",
    t: (key: string, vars?: Record<string, string>) => {
      let text = EN[key] ?? key
      if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, v)
      return text
    },
    plural: (key: string, count: number) => `${count} ${key}`,
    locale: { locale: () => "en", direction: () => "ltr" },
    toast: { show: ({ title }: { title: string }) => setToasts((list) => [...list.slice(-3), title]) },
    layout: {
      open: (key: string) => {
        const body = key.includes(":") ? key.slice(key.indexOf(":") + 1) : key
        const path = viewerPathOf(body)
        console.log("harness layout.open", key, path)
        if (path) setViewerPath(path)
      },
      close: () => undefined,
      state: () => "closed",
    },
    sessions: { list: () => [session], current: () => session },
    client: {
      rpc: () => {
        const api: Record<string, unknown> = {}
        for (const [method, fn] of Object.entries(rpcImpl)) api[method] = (input: unknown) => Promise.resolve(fn((input ?? {}) as Record<string, unknown>))
        api.events = { on: () => () => {} }
        return api
      },
    },
    stores: {
      prefs: {
        get value() {
          return prefsValue()
        },
        update: (fn: (draft: Record<string, unknown>) => void) => {
          const draft = { ...prefsValue() }
          fn(draft)
          setPrefsValue(draft)
        },
        set: (next: unknown) => setPrefsValue({ ...prefsValue(), ...(next as Record<string, unknown>) }),
      },
    },
    dialogs: {
      confirm: async () => true,
      prompt: async () => "harness",
      alert: async () => undefined,
      open: (renderFn: (dialog: { close: () => void }) => unknown) => {
        const host = document.createElement("div")
        host.className = "harness-dialog-host"
        document.body.append(host)
        const dispose = render(() => renderFn({ close: () => { dispose(); host.remove() } }) as never, host)
        return { close: () => { dispose(); host.remove() } }
      },
    },
    desktop: { os: "windows" },
    appearance: { mode: () => "dark", direction: () => "ltr" },
    ui: {},
  }
  return { ctx, viewerPath, setViewerPath, toasts, session }
}

const built = buildCtx()
setMockCtx(built.ctx)
;(globalThis as unknown as { __setViewer: (p: string) => void }).__setViewer = built.setViewerPath

const root = document.createElement("div")
root.id = "app"
document.body.append(root)

render(
  () => (
    <div class="harness-root">
      <ManagerView session={built.session} />
      <div class="harness-viewer">
        {/* Mirrors the viewer panel structure in window.tsx (wrap + close button). */}
        <div class="exp-viewer-wrap">
          <button
            type="button"
            class="exp-viewer-close"
            aria-label="close"
            title="close"
            onClick={() => {
              console.log("harness viewer close clicked")
              built.setViewerPath("")
            }}
          >
            ×
          </button>
          <ViewerHost path={built.viewerPath()} />
        </div>
      </div>
      <div class="harness-toasts">
        {built.toasts().map((title) => (
          <div class="harness-toast">{title}</div>
        ))}
      </div>
    </div>
  ),
  root,
)