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
import { HelpOverlay } from "../src/gui/help.js"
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
  const eventHandlers: Record<string, (event: unknown) => void> = {}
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
          projectFiles: () =>
            Promise.resolve(
              overrides.projectFiles
                ? (overrides.projectFiles as () => unknown)()
                : { files: ["src/a.ts", "src/b.ts", "src/c.ts"], truncated: false },
            ),
          searchInFiles: () => Promise.resolve({ results: [], scanned: 0, truncated: false }),
          fsCopy: (input: unknown) => {
            calls.push("fsCopy")
            rpcCalls.push({ method: "fsCopy", input })
            if (overrides.fsCopy) return Promise.resolve((overrides.fsCopy as (i: unknown) => unknown)(input))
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
          dirSize: (input: unknown) => {
            rpcCalls.push({ method: "dirSize", input })
            return Promise.resolve({ size: 7, files: 2, truncated: false })
          },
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
        api.events = {
          on: (name: string, cb: (event: unknown) => void) => {
            eventHandlers[name] = cb
            return () => {}
          },
        }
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
  return { ctx, clipboard, calls, rpcCalls, eventHandlers }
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

  it("#3 auto-refresh reloads panes on fsChanged", async () => {
    const { ctx, rpcCalls, eventHandlers } = managerCtx()
    ctx.stores.prefs.value.autoRefresh = true
    setMockCtx(ctx)
    mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(document.querySelectorAll(".exp-row").length).toBeGreaterThan(0))
    const before = rpcCalls.filter((c) => c.method === "fsList").length
    eventHandlers["fsChanged"]?.({ data: { directory: "C:/proj" } })
    await vi.waitFor(() => expect(rpcCalls.filter((c) => c.method === "fsList").length).toBeGreaterThan(before))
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
    const gitGroup = Array.from(document.querySelectorAll(".exp-context-item")).find((item) =>
      item.querySelector(".exp-context-label")?.textContent === "menu.gitGroup",
    ) as HTMLElement
    gitGroup.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }))
    const stage = Array.from(document.querySelectorAll(".exp-context-sub .exp-context-item")).find((item) =>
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
    // Let opCopy finish recording the undo op before reversing it.
    await new Promise((resolve) => setTimeout(resolve, 0))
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

  it("#b5-1 listing is virtualized for large directories", async () => {
    const many: FsEntry[] = Array.from({ length: 300 }, (_, i) => ({
      name: `f${String(i).padStart(3, "0")}.txt`,
      path: `C:\\proj\\f${String(i).padStart(3, "0")}.txt`,
      type: "file",
      hidden: false,
    }))
    const { ctx } = managerCtx({ fsList: () => ({ entries: many, parent: "C:/", home: "", truncated: false }) })
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBeGreaterThan(0))
    expect(el.querySelectorAll(".exp-row").length).toBeLessThan(60)
  })

  it("#b5-2 tree collapse hides the subtree", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const toggle = Array.from(el.querySelectorAll(".exp-pane-toolbar button")).find((button) =>
      button.getAttribute("title")?.includes("tool.tree"),
    ) as HTMLElement
    toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    // Left pane becomes a 3-entry tree; the right pane stays flat (2 entries).
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(5))
    const collapse = el.querySelector('.exp-row .exp-tree-toggle[aria-label="collapse"]') as HTMLElement
    collapse.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
  })

  it("#b5-10 drop target highlights on dragover", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const list = el.querySelectorAll(".exp-pane-list")[0] as HTMLElement
    list.dispatchEvent(new MouseEvent("dragover", { bubbles: true }))
    await vi.waitFor(() => expect(list.classList.contains("exp-drop-target")).toBe(true))
  })

  it("#b5-14 error status offers retry", async () => {
    let failed = true
    const { ctx, rpcCalls } = managerCtx({
      fsList: () => {
        if (failed) {
          failed = false
          return { entries: [], parent: "", home: "", truncated: false, error: "boom" }
        }
        return { entries, parent: "C:/", home: "", truncated: false }
      },
    })
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelector(".exp-pane-error")).toBeTruthy())
    const retry = el.querySelector(".exp-pane-error button") as HTMLElement
    retry.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(rpcCalls.filter((c) => c.method === "fsList").length).toBeGreaterThan(2))
  })

  it("#b8-1 truncated listing is flagged in the footer", async () => {
    const { ctx } = managerCtx({
      fsList: () => ({ entries, parent: "C:/", home: "", truncated: true }),
    })
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    expect(el.querySelector(".exp-pane-footer")?.textContent).toContain("search.truncated")
  })

  it("#b8-2 path input accepts quoted paths", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const input = el.querySelectorAll(".exp-path-input")[0] as HTMLInputElement
    input.value = ' "C:/" '
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }))
    await vi.waitFor(() => expect((el.querySelectorAll(".exp-path-input")[0] as HTMLInputElement).value).toBe("C:/"))
  })

  it("#b7-1 copy-to asks the destination and copies", async () => {
    const { ctx, rpcCalls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    const container = el.querySelector(".exp-manager")!
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 10, clientY: 10 }))
    await vi.waitFor(() => expect(document.querySelectorAll(".exp-context-item").length).toBeGreaterThan(0))
    const toolsGroup = Array.from(document.querySelectorAll(".exp-context-item")).find((entry) =>
      entry.querySelector(".exp-context-label")?.textContent === "menu.toolsGroup",
    ) as HTMLElement
    toolsGroup.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }))
    const item = Array.from(document.querySelectorAll(".exp-context-sub .exp-context-item")).find((entry) =>
      entry.querySelector(".exp-context-label")?.textContent === "menu.copyTo",
    ) as HTMLElement
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(rpcCalls.some((c) => c.method === "fsCopy" && (c.input as { destDir: string }).destDir === "n")).toBe(true))
  })

  it("#b7-2 Alt+S reports the folder size", async () => {
    const { ctx, rpcCalls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "s", altKey: true }))
    await vi.waitFor(() => expect(rpcCalls.some((c) => c.method === "dirSize")).toBe(true))
  })

  it("#b5-11 copy name list menu item", async () => {
    const { ctx, clipboard } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 10, clientY: 10 }))
    await vi.waitFor(() => expect(document.querySelectorAll(".exp-context-item").length).toBeGreaterThan(0))
    const clipGroup = Array.from(document.querySelectorAll(".exp-context-item")).find((entry) =>
      entry.querySelector(".exp-context-label")?.textContent === "menu.clipboard",
    ) as HTMLElement
    clipGroup.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }))
    const item = Array.from(document.querySelectorAll(".exp-context-sub .exp-context-item")).find((entry) =>
      entry.querySelector(".exp-context-label")?.textContent === "menu.copyNames",
    ) as HTMLElement
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith("readme.md"))
  })

  it("#b5-12 undo reverses a rename", async () => {
    const { ctx, rpcCalls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "F2" }))
    await vi.waitFor(() => expect(rpcCalls.some((c) => c.method === "fsRename")).toBe(true))
    const undo = el.querySelector('.exp-global-bar button[aria-label="tool.undo"]') as HTMLElement
    undo.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => {
      const renames = rpcCalls.filter((c) => c.method === "fsRename")
      expect(renames.length).toBe(2)
      expect((renames[1].input as { newName: string }).newName).toBe("readme.md")
    })
  })

  it("#b6-1 drop on a directory row targets that folder", async () => {
    const { ctx, rpcCalls } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("dragstart", { bubbles: true }))
    const dirRow = el.querySelectorAll(".exp-row")[0] as HTMLElement
    dirRow.dispatchEvent(new MouseEvent("drop", { bubbles: true }))
    await vi.waitFor(() => {
      const copy = rpcCalls.find((c) => c.method === "fsCopy")
      expect((copy?.input as { destDir: string }).destDir).toBe("C:\\proj\\docs")
    })
  })

  it("#b6-2 copy collision asks to overwrite", async () => {
    let first = true
    const { ctx, rpcCalls } = managerCtx({
      fsCopy: () => {
        if (first) {
          first = false
          return { results: [{ path: "C:\\proj\\readme.md", ok: false, error: "The destination already exists." }] }
        }
        return { results: [{ path: "C:\\proj\\readme.md", ok: true }] }
      },
    })
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    const copy = Array.from(el.querySelectorAll(".exp-pane-toolbar button")).find((button) =>
      button.getAttribute("title")?.includes("tool.copy"),
    ) as HTMLElement
    copy.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(ctx.dialogs.confirm).toHaveBeenCalled())
    await vi.waitFor(() => {
      const copies = rpcCalls.filter((c) => c.method === "fsCopy")
      expect(copies.length).toBe(2)
      expect((copies[1].input as { overwrite?: boolean }).overwrite).toBe(true)
    })
  })

  it("#b6-5 Ctrl+P pins the cursor file", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    const container = el.querySelector(".exp-manager")!
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "p", ctrlKey: true }))
    await vi.waitFor(() => expect((ctx.stores.prefs.value.pinnedFiles as string[]).length).toBe(1))
  })

  it("#b5-3 batch rename flags collisions", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => (
      <RenameDialog
        deps={{ ctx, entries: [
          { name: "a.txt", path: "C:\\proj\\a.txt", type: "file", hidden: false },
          { name: "b.txt", path: "C:\\proj\\b.txt", type: "file", hidden: false },
        ], onDone: () => undefined }}
        onClose={() => undefined}
      />
    ))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-rename-item").length).toBe(2))
    const mode = el.querySelector(".exp-rename-row select") as HTMLSelectElement
    mode.value = "regex"
    mode.dispatchEvent(new Event("change", { bubbles: true }))
    const inputs = el.querySelectorAll(".exp-rename-input")
    const pattern = inputs[0] as HTMLInputElement
    const replacement = inputs[1] as HTMLInputElement
    pattern.value = "."
    pattern.dispatchEvent(new Event("input", { bubbles: true }))
    replacement.value = "z"
    replacement.dispatchEvent(new Event("input", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-rename-item.collision").length).toBe(2))
  })

  it("#b5-9 help includes the power tools section", async () => {
    setMockCtx({ id: "explorer", t: (key: string) => key, locale: { locale: () => "en", direction: () => "ltr" } })
    const el = mount(() => <HelpOverlay onClose={() => undefined} />)
    await vi.waitFor(() => expect(el.textContent).toContain("Power tools"))
  })

  it("#b6-4 hotlist removes favorites", async () => {
    const { ctx } = managerCtx()
    ctx.stores.prefs.value.favorites = [{ id: "proj", name: "proj", path: "C:/proj" }]
    setMockCtx(ctx)
    const el = mount(() => <HotlistPanel onClose={() => undefined} onOpenDir={() => undefined} onOpenFile={() => undefined} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-hotlist-remove").length).toBe(1))
    const remove = el.querySelector(".exp-hotlist-remove") as HTMLElement
    remove.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect((ctx.stores.prefs.value.favorites as unknown[]).length).toBe(0))
  })

  it("#b6-7 i18n en/ca/es key parity", async () => {
    const { definition } = await import("../src/gui/definition.js")
    const i18n = (definition as { i18n: Record<string, Record<string, string>> }).i18n
    const en = Object.keys(i18n.en).sort()
    for (const locale of ["ca", "es"]) {
      expect(Object.keys(i18n[locale]).sort()).toEqual(en)
    }
  })
})