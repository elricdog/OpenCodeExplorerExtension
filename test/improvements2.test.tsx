import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setMockCtx } from "./mocks/plugin-gui.js"
import { createPane } from "../src/gui/paneState.js"
import { ManagerView } from "../src/gui/manager.js"
import { CsvViewer } from "../src/gui/viewer/table.js"
import { JsonViewer } from "../src/gui/viewer/json.js"
import { HexViewer } from "../src/gui/viewer/hex.js"
import { ImageViewer } from "../src/gui/viewer/image.js"
import { TextViewer } from "../src/gui/viewer/text.js"
import { SearchView } from "../src/gui/search.js"
import { QuickOpenView } from "../src/gui/quickopen.js"
import { markDirty, dirtyPaths } from "../src/gui/viewer/dirty.js"
import { defaultPrefs } from "../src/gui/definition.js"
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
  markDirty("C:/proj/readme.md", false)
})

function mount(node: () => unknown): HTMLElement {
  const el = document.createElement("div")
  document.body.append(el)
  disposers.push(render(node as never, el))
  return el
}

function clipboardMock() {
  const clipboard = { writeText: vi.fn(async () => undefined) }
  Object.defineProperty(globalThis.navigator, "clipboard", { value: clipboard, configurable: true })
  return clipboard
}

function managerCtx(overrides: Record<string, unknown> = {}) {
  const clipboard = clipboardMock()
  const layoutOpen = vi.fn()
  const ctx = {
    id: "explorer",
    t: (key: string) => key,
    plural: (key: string, count: number) => `${count} ${key}`,
    locale: { locale: () => "en", direction: () => "ltr" },
    toast: { show: vi.fn() },
    layout: { open: layoutOpen, close: vi.fn(), state: () => "closed" },
    sessions: { list: () => [session], current: () => session },
    client: {
      rpc: () => {
        const api: Record<string, unknown> = {
          fsList: (input: { path: string }) =>
            Promise.resolve(
              input.path === "C:/proj"
                ? { entries, parent: "", home: "", truncated: false }
                : { entries: [], parent: "", home: "", truncated: false },
            ),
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
            Promise.resolve(overrides.fsReadText ? (overrides.fsReadText as (p: string) => unknown)(input.path) : { text: "a\nb", encoding: "utf-8", size: 3, truncated: false }),
          fsReadBytes: () => Promise.resolve({ data: "QUI=", size: 2, start: 0, end: 2 }),
          fsStat: (input: { path: string }) =>
            Promise.resolve(overrides.fsStat ? (overrides.fsStat as (p: string) => unknown)(input.path) : { mtimeMs: 1 }),
          gitStatus: () => Promise.resolve({ changes: [] }),
          diskFree: () => Promise.resolve({ free: 1, total: 2 }),
          projectFiles: () => Promise.resolve({ files: ["src/a.ts"], truncated: false }),
          searchInFiles: () =>
            Promise.resolve({
              results: [{ path: "C:/proj/a.ts", relative: "a.ts", line: 1, column: 1, text: "x hit y", matchStart: 2, matchEnd: 5 }],
              scanned: 1,
              truncated: false,
            }),
          fsCopy: () => Promise.resolve({ results: [] }),
          fsMove: () => Promise.resolve({ results: [] }),
          fsMkdir: () => Promise.resolve({ ok: true }),
        }
        api.events = { on: () => () => {} }
        return api
      },
    },
    stores: {
      prefs: reactivePrefs(),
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
  return { ctx, clipboard, layoutOpen }
}

/** Minimal reactive prefs stand-in: reads track a tick so renders re-run. */
function reactivePrefs() {
  const value: Record<string, unknown> = {
    showHidden: false,
    paneSort: {},
    paneFilterHistory: {},
    paneCursor: {},
    lastSearch: "",
    lastPaths: {},
    recentFiles: [],
    viewerFontSize: 13,
    viewerWrap: false,
    editorApp: "code",
  }
  const [tick, setTick] = createSignal(0)
  return {
    get value() {
      tick()
      return value
    },
    update: (fn: (draft: Record<string, unknown>) => void) => {
      fn(value)
      setTick((n) => n + 1)
    },
    set: (next: unknown) => {
      Object.assign(value, next)
      setTick((n) => n + 1)
    },
  }
}

describe("new improvements batch 2", () => {
  it("#1 filter match is bolded in rows", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const filter = el.querySelector(".exp-filter") as HTMLInputElement
    filter.value = "ead"
    filter.dispatchEvent(new Event("input", { bubbles: true }))
    await vi.waitFor(() => {
      const row = Array.from(el.querySelectorAll(".exp-row")).find((node) => node.textContent?.includes("readme.md"))
      expect(row?.querySelector("b")?.textContent).toBe("ead")
    })
  })

  it("#2 name column resizes", () => {
    const rpcMethods: Record<string, (input: never) => Promise<unknown>> = {
      fsList: () => Promise.resolve({ entries, parent: "", home: "", truncated: false }),
      fsDetails: () => Promise.resolve({ entries: [] }),
      gitStatus: () => Promise.resolve({ changes: [] }),
      diskFree: () => Promise.resolve({ free: 1, total: 2 }),
    }
    const pane = createPane("left", {
      showHidden: () => true,
      rpc: (method: string, input: Record<string, unknown>) => rpcMethods[method](input as never),
    } as never)
    expect(pane.nameWidth()).toBeUndefined()
    pane.setNameWidth(50)
    expect(pane.nameWidth()).toBe(80) // clamped to the minimum
    pane.setNameWidth(300)
    expect(pane.nameWidth()).toBe(300)
    pane.setNameWidth(9999)
    expect(pane.nameWidth()).toBe(480) // clamped to the maximum
  })

  it("#3 Ctrl+A toggles selection", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    const press = () => container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "a", ctrlKey: true }))
    press()
    // Selection is per pane: the active pane's two entries.
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row.selected").length).toBe(2))
    press()
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row.selected").length).toBe(0))
  })

  it("#4 path bar navigates on Enter", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const input = el.querySelector(".exp-path-input") as HTMLInputElement
    input.value = "C:/"
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }))
    await vi.waitFor(() => expect((el.querySelector(".exp-path-input") as HTMLInputElement).value).toBe("C:/"))
  })

  it("#13 footer shows X of Y when filtering", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const filter = el.querySelector(".exp-filter") as HTMLInputElement
    filter.value = "ead"
    filter.dispatchEvent(new Event("input", { bubbles: true }))
    await vi.waitFor(() => {
      const count = el.querySelector(".exp-pane-count")
      expect(count?.textContent).toContain("1 de 2")
    })
  })

  it("#20 context menu copies the relative path", async () => {
    const { ctx, clipboard } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 10, clientY: 10 }))
    await vi.waitFor(() => expect(document.querySelector(".exp-context-menu")).toBeTruthy())
    const group = Array.from(document.querySelectorAll(".exp-context-item")).find((node) =>
      node.querySelector(".exp-context-label")?.textContent === "menu.clipboard",
    ) as HTMLElement
    group.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }))
    const item = Array.from(document.querySelectorAll(".exp-context-sub .exp-context-item")).find((node) =>
      node.textContent?.includes("menu.copyRelPath"),
    ) as HTMLElement
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled())
    expect(clipboard.writeText.mock.calls[0][0]).toBe("readme.md")
  })
})

describe("viewers batch 2", () => {
  it("#8 csv detects semicolons", async () => {
    const { ctx } = managerCtx({ fsReadText: () => ({ text: "a;b;c", encoding: "utf-8", size: 5, truncated: false }) })
    setMockCtx(ctx)
    const el = mount(() => <CsvViewer path="C:/proj/x.csv" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-table-cell").length).toBe(3))
  })

  it("#9 json copies the key path", async () => {
    const { ctx, clipboard } = managerCtx({ fsReadText: () => ({ text: '{\n  "a": {\n    "b": 1\n  }\n}', encoding: "utf-8", size: 5, truncated: false }) })
    setMockCtx(ctx)
    const el = mount(() => <JsonViewer path="C:/proj/x.json" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-json-line").length).toBe(5))
    const bLine = el.querySelectorAll(".exp-json-line")[2] as HTMLElement
    bLine.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled())
    expect(clipboard.writeText.mock.calls[0][0]).toBe("a.b")
  })

  it("#6 hex ascii click selects the byte", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <HexViewer path="C:/proj/x.bin" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-hex-ascii-byte").length).toBe(2))
    const ascii = el.querySelectorAll(".exp-hex-ascii-byte")[1] as HTMLElement
    ascii.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => {
      const selected = el.querySelectorAll(".exp-hex-ascii-byte.selected")
      expect(selected.length).toBe(1)
    })
  })

  it("#7 image double click toggles zoom", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ImageViewer path="C:/proj/x.png" />)
    await vi.waitFor(() => expect(el.querySelector(".exp-viewer-image")).toBeTruthy())
    const image = el.querySelector(".exp-viewer-image") as HTMLElement
    image.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelector(".exp-viewer-bar")?.textContent).toContain("100%"))
  })

  it("#15/#16 editor wrap class and caret position", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    ctx.stores.prefs.value.viewerWrap = true
    setMockCtx(ctx)
    const el = mount(() => <TextViewer path="C:/proj/readme.md" edit />)
    await vi.waitFor(() => expect(el.querySelector(".exp-viewer-editor")).toBeTruthy())
    const editor = el.querySelector(".exp-viewer-editor") as HTMLTextAreaElement
    expect(editor.classList.contains("wrap")).toBe(true)
    editor.value = "x\nyy"
    editor.selectionStart = 3
    editor.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "y" }))
    await vi.waitFor(() => expect(el.querySelector(".exp-viewer-edit-badge")?.textContent).toContain("2:2"))
  })

  it("#18 dirty paths drive the tab dot", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    mount(() => <TextViewer path="C:/proj/readme.md" edit />)
    await vi.waitFor(() => expect(dirtyPaths().has("C:/proj/readme.md")).toBe(false))
    markDirty("C:/proj/readme.md", true)
    expect(dirtyPaths().has("C:/proj/readme.md")).toBe(true)
  })
})

describe("search and quick open batch 2", () => {
  it("#10 ctrl+enter opens the first match", async () => {
    const { ctx, layoutOpen } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <SearchView session={session} />)
    const input = el.querySelector(".exp-search-input") as HTMLInputElement
    input.value = "hit"
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }))
    await vi.waitFor(() => expect(el.querySelector(".exp-search-file")).toBeTruthy())
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", ctrlKey: true }))
    await vi.waitFor(() => expect(layoutOpen).toHaveBeenCalled())
  })

  it("#11 ctrl+enter opens the editor tab", async () => {
    const { ctx, layoutOpen } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <QuickOpenView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-quickopen-row").length).toBe(1))
    const container = el.querySelector(".exp-quickopen") as HTMLElement
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", ctrlKey: true }))
    await vi.waitFor(() => expect(layoutOpen).toHaveBeenCalled())
    expect(String(layoutOpen.mock.calls[0][0])).toContain(":edit")
  })

  it("#19 empty query shows recent files", async () => {
    const { ctx } = managerCtx()
    ctx.stores.prefs.value.recentFiles = ["C:/other/late.ts"]
    setMockCtx(ctx)
    const el = mount(() => <QuickOpenView session={session} />)
    await vi.waitFor(() => {
      const rows = Array.from(el.querySelectorAll(".exp-quickopen-row")).map((row) =>
        row.textContent?.replace(/[☆★]/g, ""),
      )
      expect(rows).toEqual(["late.ts"])
    })
  })
})

describe("batch 2 extras", () => {
  it("#5 wrap button shows active state", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <TextViewer path="C:/proj/readme.md" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-viewer-actions button").length).toBeGreaterThan(0))
    const wrapButton = Array.from(el.querySelectorAll(".exp-viewer-actions button")).find((button) =>
      button.title === "viewer.wrap",
    ) as HTMLElement
    expect(wrapButton.classList.contains("active")).toBe(false)
    ctx.stores.prefs.update((draft) => {
      draft.viewerWrap = true
    })
    await vi.waitFor(() => expect(wrapButton.classList.contains("active")).toBe(true))
  })

  it("#12 pane remembers its last path", async () => {
    const savedPaths = new Map<string, string>()
    const saved = {
      lastPath: (side: string) => savedPaths.get(side),
      saveLastPath: (side: string, path: string) => savedPaths.set(side, path),
    }
    const rpcMethods: Record<string, (input: never) => Promise<unknown>> = {
      fsList: () => Promise.resolve({ entries, parent: "", home: "", truncated: false }),
      fsDetails: () => Promise.resolve({ entries: [] }),
      gitStatus: () => Promise.resolve({ changes: [] }),
      diskFree: () => Promise.resolve({ free: 1, total: 2 }),
    }
    const pane = createPane("left", {
      showHidden: () => true,
      rpc: (method: string, input: Record<string, unknown>) => rpcMethods[method](input as never),
      saved,
    } as never)
    await pane.load("C:/proj")
    expect(savedPaths.get("left")).toBe("C:/proj")
    const second = createPane("left", {
      showHidden: () => true,
      rpc: (method: string, input: Record<string, unknown>) => rpcMethods[method](input as never),
      saved,
    } as never)
    expect(second.path()).toBe("C:/proj")
  })
})

describe("settings batch 2", () => {
  it("#14 default prefs are factory values", () => {
    const defaults = defaultPrefs()
    expect(defaults.showHidden).toBe(false)
    expect(defaults.viewerFontSize).toBe(13)
    expect(defaults.useRecycleBin).toBe(false)
    expect(defaults.lastPaths).toEqual({})
  })
})
