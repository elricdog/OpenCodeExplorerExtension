import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setMockCtx } from "./mocks/plugin-gui.js"
import { ManagerView } from "../src/gui/manager.js"
import { RenameDialog } from "../src/gui/rename.js"
import {
  ArchiveDialog,
  DuplicatesDialog,
  HotlistPanel,
  OpenWithDialog,
  PrefsIODialog,
  RecycleDialog,
  ReplaceDialog,
} from "../src/gui/tools.js"
import { TextViewer } from "../src/gui/viewer/text.js"
import { HexViewer } from "../src/gui/viewer/hex.js"
import { ImageViewer } from "../src/gui/viewer/image.js"
import { MediaViewer } from "../src/gui/viewer/media.js"
import { clearUndo } from "../src/gui/undolog.js"
import type { FsEntry } from "../src/rpc.js"

const session = { id: "ses_1", directory: "C:/proj" }

const entries: FsEntry[] = [
  { name: "docs", path: "C:\\proj\\docs", type: "directory", hidden: false },
  { name: "readme.md", path: "C:\\proj\\readme.md", type: "file", hidden: false },
]

const disposers: (() => void)[] = []

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  document.body.innerHTML = ""
  vi.restoreAllMocks()
  clearUndo()
})

function mount(node: () => unknown): HTMLElement {
  const el = document.createElement("div")
  document.body.append(el)
  disposers.push(render(node as never, el))
  return el
}

function managerCtx(overrides: Record<string, unknown> = {}) {
  const clipboard = { writeText: vi.fn(async () => undefined) }
  Object.defineProperty(globalThis.navigator, "clipboard", { value: clipboard, configurable: true })
  const calls: string[] = []
  const rpcCalls: Array<{ method: string; input: unknown }> = []
  const [tick, setTick] = createSignal(0)
  const prefsValue: Record<string, unknown> = {
    showHidden: false,
    paneSort: {},
    paneFilterHistory: {},
    paneCursor: {},
    lastSearch: "",
    lastPaths: {},
    recentFiles: [],
    pinnedFiles: [],
    favorites: [],
    viewerFontSize: 13,
    viewerWrap: false,
    editorApp: "code",
    useRecycleBin: false,
    autoRefresh: false,
    syncPanes: false,
    paneMode: {},
  }
  const ctx = {
    id: "explorer",
    t: (key: string) => key,
    plural: (key: string, count: number) => `${count} ${key}`,
    locale: { locale: () => "en", direction: () => "ltr" },
    toast: { show: vi.fn() },
    layout: { open: vi.fn(), close: vi.fn(), state: () => "closed" },
    sessions: { list: () => [session], current: () => session },
    client: {
      rpc: () => {
        const api: Record<string, unknown> = {
          fsList: (input: { path: string }) => {
            rpcCalls.push({ method: "fsList", input })
            if (overrides.fsList) return Promise.resolve((overrides.fsList as (i: unknown) => unknown)(input))
            return Promise.resolve(
              input.path === "C:/proj"
                ? { entries, parent: "C:/", home: "C:/home", truncated: false }
                : input.path === "C:/"
                  ? { entries: [], parent: "", home: "C:/home", truncated: false }
                  : { entries: [], parent: "", home: "", truncated: false },
            )
          },
          fsTree: (input: { path: string }) => {
            rpcCalls.push({ method: "fsTree", input })
            return Promise.resolve({
              entries: [
                { name: "docs", path: "C:\\proj\\docs", type: "directory", hidden: false, depth: 0 },
                { name: "inner", path: "C:\\proj\\docs\\inner", type: "directory", hidden: false, depth: 1 },
                { name: "readme.md", path: "C:\\proj\\readme.md", type: "file", hidden: false, depth: 0 },
              ],
            })
          },
          fsDetails: (input: { paths: string[] }) =>
            Promise.resolve({
              entries: input.paths.map((path) => ({
                path,
                size: 1,
                mtimeMs: 1,
                birthtimeMs: 1,
                readonly: false,
                isFile: true,
                isDirectory: false,
              })),
            }),
          fsReadText: (input: { path: string }) =>
            Promise.resolve(
              overrides.fsReadText
                ? (overrides.fsReadText as (p: string) => unknown)(input.path)
                : { text: "foo foo\nbar", encoding: "utf-8", size: 11, truncated: false },
            ),
          fsReadBytes: (input: { path: string; offset: number }) => {
            rpcCalls.push({ method: "fsReadBytes", input })
            if (overrides.fsReadBytes) return Promise.resolve((overrides.fsReadBytes as (i: unknown) => unknown)(input))
            return Promise.resolve({ data: "AA==", size: 2, start: input.offset, end: input.offset + 2 })
          },
          fsStat: () => Promise.resolve({ mtimeMs: 1 }),
          gitStatus: () =>
            Promise.resolve({ changes: [{ path: "C:/proj/readme.md", status: "modified" }] }),
          diskFree: () => Promise.resolve({ free: 1, total: 2 }),
          projectFiles: () => Promise.resolve({ files: [], truncated: false }),
          searchInFiles: () => Promise.resolve({ results: [], scanned: 0, truncated: false }),
          fsCopy: (input: unknown) => {
            calls.push("fsCopy")
            rpcCalls.push({ method: "fsCopy", input })
            return Promise.resolve({ results: [] })
          },
          fsMove: (input: unknown) => {
            calls.push("fsMove")
            rpcCalls.push({ method: "fsMove", input })
            return Promise.resolve({ results: [] })
          },
          fsRename: (input: unknown) => {
            calls.push("fsRename")
            rpcCalls.push({ method: "fsRename", input })
            return Promise.resolve({ ok: true })
          },
          fsMkdir: () => Promise.resolve({ ok: true }),
          fsDelete: (input: { paths: string[] }) => {
            calls.push("fsDelete")
            rpcCalls.push({ method: "fsDelete", input })
            return Promise.resolve({ results: input.paths.map((path) => ({ path, ok: true })) })
          },
          recycle: () => Promise.resolve({ results: [] }),
          gitStage: (input: unknown) => {
            calls.push("gitStage")
            rpcCalls.push({ method: "gitStage", input })
            return Promise.resolve({ ok: true })
          },
          dirSize: () => Promise.resolve({ size: 7, files: 2, truncated: false }),
          replaceInFiles: (input: unknown) => {
            calls.push("replaceInFiles")
            rpcCalls.push({ method: "replaceInFiles", input })
            return Promise.resolve({
              results: [{ path: "C:/proj/a.txt", relative: "a.txt", count: 2, preview: ["foo"] }],
              scanned: 1,
              truncated: false,
            })
          },
          findDuplicates: () =>
            Promise.resolve({ groups: [{ hash: "h", size: 2, paths: ["C:/proj/a.txt", "C:/proj/b.txt"] }], scanned: 2, truncated: false }),
          archiveList: () => Promise.resolve({ entries: ["inner.txt"] }),
          archiveExtract: (input: unknown) => {
            calls.push("archiveExtract")
            rpcCalls.push({ method: "archiveExtract", input })
            return Promise.resolve({ ok: true })
          },
          recycleList: () => Promise.resolve({ entries: [{ name: "old.txt", size: 3, deletedOn: "" }] }),
          recycleRestore: (input: unknown) => {
            calls.push("recycleRestore")
            rpcCalls.push({ method: "recycleRestore", input })
            return Promise.resolve({ ok: true })
          },
          openInEditor: (input: unknown) => {
            calls.push("openInEditor")
            rpcCalls.push({ method: "openInEditor", input })
            return Promise.resolve({ ok: true })
          },
        }
        api.events = { on: () => () => {} }
        return api
      },
    },
    stores: {
      prefs: {
        get value() {
          tick()
          return prefsValue
        },
        update: (fn: (draft: Record<string, unknown>) => void) => {
          fn(prefsValue)
          setTick((n) => n + 1)
        },
        set: (next: unknown) => {
          Object.assign(prefsValue, next)
          setTick((n) => n + 1)
        },
      },
    },
    dialogs: {
      confirm: vi.fn(async () => true),
      prompt: vi.fn(async () => "n"),
      alert: vi.fn(async () => {}),
      open: vi.fn(),
    },
    desktop: { os: "windows" },
    appearance: { mode: () => "dark", direction: () => "ltr" },
    ui: {},
  }
  return { ctx, clipboard, calls, rpcCalls }
}

describe("batch 2026: manager features", () => {
  it("#1 drag & drop copies between panes", async () => {
    const { ctx, calls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("dragstart", { bubbles: true }))
    const rightList = el.querySelectorAll(".exp-pane-list")[1] as HTMLElement
    rightList.dispatchEvent(new MouseEvent("drop", { bubbles: true, ctrlKey: false }))
    await vi.waitFor(() => expect(calls).toContain("fsCopy"))
  })

  it("#3 auto-refresh reloads panes on the interval", async () => {
    vi.useFakeTimers()
    try {
      const { ctx, rpcCalls } = managerCtx()
      ctx.stores.prefs.value.autoRefresh = true
      setMockCtx(ctx)
      mount(() => <ManagerView session={session} />)
      // Flush the initial loads' microtasks.
      await vi.advanceTimersByTimeAsync(0)
      const before = rpcCalls.filter((c) => c.method === "fsList").length
      await vi.advanceTimersByTimeAsync(5000)
      const after = rpcCalls.filter((c) => c.method === "fsList").length
      expect(after).toBeGreaterThan(before)
    } finally {
      vi.useRealTimers()
    }
  })

  it("#5 tree toggle loads fsTree and indents", async () => {
    const { ctx, rpcCalls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const toggle = Array.from(el.querySelectorAll(".exp-pane-toolbar button")).find((button) =>
      button.getAttribute("title")?.includes("tool.tree"),
    ) as HTMLElement
    toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(rpcCalls.some((c) => c.method === "fsTree")).toBe(true))
    await vi.waitFor(() => {
      const deep = el.querySelector('.exp-col-name[style*="padding-left: 12px"]')
      expect(deep).toBeTruthy()
    })
  })

  it("#6 hotlist shows favorites and navigates", async () => {
    const { ctx } = managerCtx()
    ctx.stores.prefs.value.favorites = [{ id: "proj", name: "proj", path: "C:/proj" }]
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const star = el.querySelector('.exp-global-bar button[aria-label="tool.hotlist"]') as HTMLElement
    star.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(document.querySelector(".exp-hotlist")?.textContent).toContain("proj"))
  })

  it("#8 synced panes mirror navigation", async () => {
    const { ctx } = managerCtx()
    ctx.stores.prefs.value.syncPanes = true
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const input = el.querySelectorAll(".exp-path-input")[0] as HTMLInputElement
    input.value = "C:/"
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }))
    await vi.waitFor(() => {
      const right = el.querySelectorAll(".exp-path-input")[1] as HTMLInputElement
      expect(right.value).toBe("C:/")
    })
  })

  it("#9 context menu stages git changes", async () => {
    const { ctx, calls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 10, clientY: 10 }))
    await vi.waitFor(() => expect(document.querySelectorAll(".exp-context-item").length).toBeGreaterThan(0))
    const stage = Array.from(document.querySelectorAll(".exp-context-item")).find((item) =>
      item.querySelector(".exp-context-label")?.textContent === "menu.stage",
    ) as HTMLElement
    stage.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("gitStage"))
  })

  it("#15 undo reverses a copy", async () => {
    const { ctx, calls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    const copy = Array.from(el.querySelectorAll(".exp-pane-toolbar button")).find((button) =>
      button.getAttribute("title")?.includes("tool.copy"),
    ) as HTMLElement
    copy.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("fsCopy"))
    const undo = el.querySelector('.exp-global-bar button[aria-label="tool.undo"]') as HTMLElement
    undo.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("fsDelete"))
  })

  it("#20 rows and lists are accessible", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    expect(el.querySelectorAll('.exp-row[aria-label]').length).toBe(4)
    expect(el.querySelectorAll('.exp-pane-list[role="listbox"]').length).toBe(2)
  })
})

describe("batch 2026: dialogs", () => {
  it("#2 batch rename previews and applies", async () => {
    const { ctx, calls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => (
      <RenameDialog
        deps={{ ctx, entries: entries.slice(1), onDone: () => undefined }}
        onClose={() => undefined}
      />
    ))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-rename-item").length).toBe(1))
    const pattern = el.querySelector(".exp-rename-input") as HTMLInputElement
    pattern.value = "pre_"
    pattern.dispatchEvent(new Event("input", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelector(".exp-rename-item")?.textContent).toContain("pre_readme.md"))
    const apply = Array.from(el.querySelectorAll(".exp-rename-actions button")).find((button) =>
      button.textContent === "rename.apply",
    ) as HTMLElement
    apply.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("fsRename"))
  })

  it("#4 replace dialog previews and applies", async () => {
    const { ctx, calls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ReplaceDialog directory="C:/proj" onClose={() => undefined} />)
    const find = el.querySelector(".exp-replace-input") as HTMLInputElement
    find.value = "foo"
    find.dispatchEvent(new Event("input", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelector(".exp-replace-file")?.textContent).toBe("a.txt"))
    const apply = Array.from(el.querySelectorAll(".exp-replace-actions button")).find((button) =>
      button.textContent === "replace.apply",
    ) as HTMLElement
    apply.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("replaceInFiles"))
  })

  it("#7 archive dialog lists and extracts", async () => {
    const { ctx, calls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ArchiveDialog path="C:/proj/a.zip" destDir="C:/proj" onClose={() => undefined} />)
    await vi.waitFor(() => expect(el.querySelector(".exp-archive-entry")?.textContent).toBe("inner.txt"))
    const extract = Array.from(el.querySelectorAll(".exp-archive-actions button")).find((button) =>
      button.textContent === "menu.archiveExtract",
    ) as HTMLElement
    extract.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("archiveExtract"))
  })

  it("#16 recycle dialog lists and restores", async () => {
    const { ctx, calls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <RecycleDialog onClose={() => undefined} />)
    await vi.waitFor(() => expect(el.querySelector(".exp-recycle-name")?.textContent).toBe("old.txt"))
    const restore = el.querySelector(".exp-recycle-item button") as HTMLElement
    restore.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("recycleRestore"))
  })

  it("#17 open-with launches the chosen app", async () => {
    const { ctx, calls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <OpenWithDialog path="C:/proj/a.txt" onClose={() => undefined} />)
    const notepad = Array.from(el.querySelectorAll(".exp-openwith-item")).find((button) => button.textContent === "notepad") as HTMLElement
    notepad.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("openInEditor"))
  })

  it("#19 duplicates dialog lists groups", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <DuplicatesDialog directory="C:/proj" onClose={() => undefined} />)
    await vi.waitFor(() => expect(el.querySelector(".exp-duplicates-path")?.textContent).toBe("C:/proj/a.txt"))
  })

  it("#14 prefs dialog exports and imports", async () => {
    const { ctx, clipboard } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <PrefsIODialog onClose={() => undefined} />)
    const exportButton = Array.from(el.querySelectorAll(".exp-prefsio-actions button")).find((button) =>
      button.textContent === "prefs.export",
    ) as HTMLElement
    exportButton.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled())
    const text = el.querySelector(".exp-prefsio-text") as HTMLTextAreaElement
    text.value = JSON.stringify({ showHidden: true })
    text.dispatchEvent(new Event("input", { bubbles: true }))
    const importButton = Array.from(el.querySelectorAll(".exp-prefsio-actions button")).find((button) =>
      button.textContent === "prefs.import",
    ) as HTMLElement
    importButton.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(ctx.stores.prefs.value.showHidden).toBe(true))
  })

  it("#10 editor replace-all rewrites the draft", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <TextViewer path="C:/proj/a.txt" edit={true} />)
    await vi.waitFor(() => expect((el.querySelector(".exp-viewer-editor") as HTMLTextAreaElement).value).toBe("foo foo\nbar"))
    const inputs = el.querySelectorAll(".exp-editor-replace")
    const find = inputs[0] as HTMLInputElement
    const withValue = inputs[1] as HTMLInputElement
    find.value = "foo"
    find.dispatchEvent(new Event("input", { bubbles: true }))
    withValue.value = "bar"
    withValue.dispatchEvent(new Event("input", { bubbles: true }))
    const replace = Array.from(el.querySelectorAll(".exp-viewer-bar button")).find((button) =>
      button.getAttribute("title") === "editor.replaceAll",
    ) as HTMLElement
    replace.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => {
      const editor = el.querySelector(".exp-viewer-editor") as HTMLTextAreaElement
      expect(editor.value).toContain("bar bar")
    })
  })

  it("#11 hex streams the next chunk on scroll", async () => {
    const { ctx } = managerCtx({
      fsReadBytes: (input: { offset: number }) =>
        input.offset === 0
          ? { data: "AAA=", size: 4, start: 0, end: 2 }
          : { data: "BBB=", size: 4, start: 2, end: 4 },
    })
    setMockCtx(ctx)
    const el = mount(() => <HexViewer path="C:/proj/x.bin" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-hex-ascii-byte").length).toBe(2))
    const scroller = el.querySelector(".exp-viewer-hex") as HTMLElement
    scroller.dispatchEvent(new Event("scroll", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-hex-ascii-byte").length).toBe(4))
  })

  it("#12 image navigates to the next sibling", async () => {
    const { ctx, rpcCalls } = managerCtx({
      fsReadBytes: () => ({ data: "AA==", size: 2, start: 0, end: 2 }),
      fsList: (input: { path: string }) =>
        input.path.split("\\").join("/") === "C:/proj"
          ? {
              entries: [
                { name: "a.png", path: "C:/proj/a.png", type: "file", hidden: false },
                { name: "b.png", path: "C:/proj/b.png", type: "file", hidden: false },
              ],
              parent: "C:/",
              home: "",
              truncated: false,
            }
          : { entries: [], parent: "", home: "", truncated: false },
    })
    setMockCtx(ctx)
    // The sibling list comes from fsList on the parent directory.
    const el = mount(() => <ImageViewer path="C:/proj/a.png" />)
    await vi.waitFor(() => expect(el.querySelector(".exp-viewer-image img")).toBeTruthy())
    const next = el.querySelector('.exp-viewer-bar button[aria-label="viewer.nextImage"]') as HTMLButtonElement
    await vi.waitFor(() => expect(next.disabled).toBe(false))
    next.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() =>
      expect(rpcCalls.some((c) => c.method === "fsReadBytes" && (c.input as { path: string }).path.includes("b.png"))).toBe(true),
    )
  })

  it("#13 media viewer embeds audio", async () => {
    if (!("createObjectURL" in URL)) (URL as unknown as { createObjectURL: unknown }).createObjectURL = () => "blob:test"
    const { ctx } = managerCtx({ fsReadBytes: () => ({ data: "AA==", size: 2, start: 0, end: 2 }) })
    setMockCtx(ctx)
    const el = mount(() => <MediaViewer path="C:/proj/a.mp3" kind="audio" />)
    await vi.waitFor(() => expect(el.querySelector(".exp-media-audio")).toBeTruthy())
  })
})