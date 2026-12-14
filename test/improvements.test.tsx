import { render } from "solid-js/web"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setMockCtx } from "./mocks/plugin-gui.js"
import { createPane } from "../src/gui/paneState.js"
import { ManagerView } from "../src/gui/manager.js"
import { CsvViewer } from "../src/gui/viewer/table.js"
import { JsonViewer } from "../src/gui/viewer/json.js"
import { QuickOpenView } from "../src/gui/quickopen.js"
import { HelpOverlay } from "../src/gui/help.js"
import type { FsEntry } from "../src/rpc.js"

const session = { id: "ses_1", directory: "C:/proj" }

const entries: FsEntry[] = [
  { name: "docs", path: "C:\\proj\\docs", type: "directory", hidden: false },
  { name: "readme.md", path: "C:\\proj\\readme.md", type: "file", hidden: false },
  { name: "alpha.txt", path: "C:\\proj\\alpha.txt", type: "file", hidden: false },
]

const disposers: (() => void)[] = []

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  document.body.innerHTML = ""
  vi.restoreAllMocks()
})

function mount(node: () => unknown): HTMLElement {
  const el = document.createElement("div")
  document.body.append(el)
  disposers.push(render(node as never, el))
  return el
}

describe("pane persistence (#1-#3)", () => {
  const store = {
    sort: new Map<string, string>(),
    history: new Map<string, string[]>(),
    cursor: new Map<string, string>(),
  }
  const saved = {
    sort: (side: string) => {
      const raw = store.sort.get(side)
      const match = /^(\w+):(-?1)$/.exec(raw ?? "")
      if (!match) return undefined
      return { col: match[1] as "name" | "size" | "date", dir: (match[2] === "-1" ? -1 : 1) as 1 | -1 }
    },
    saveSort: (side: string, col: string, dir: number) => store.sort.set(side, `${col}:${dir}`),
    filterHistory: (side: string) => store.history.get(side) ?? [],
    saveFilterHistory: (side: string, list: string[]) => store.history.set(side, list),
    cursorName: (side: string) => store.cursor.get(side),
    saveCursorName: (side: string, name: string) => store.cursor.set(side, name),
  }
  const rpcMethods: Record<string, (input: never) => Promise<unknown>> = {
    fsList: (input: { path: string }) =>
      Promise.resolve({ entries, parent: "", home: "", truncated: false }),
    fsDetails: (input: { paths: string[] }) =>
      Promise.resolve({ entries: input.paths.map((path) => ({ path, size: 1, mtimeMs: 1, birthtimeMs: 1, readonly: false, isFile: true, isDirectory: false })) }),
    gitStatus: () => Promise.resolve({ changes: [] }),
    diskFree: () => Promise.resolve({ free: 1, total: 2 }),
  }
  const rpc = (method: string, input: Record<string, unknown>) => rpcMethods[method](input as never)

  it("remembers sort, filter history and cursor across panes", async () => {
    const first = createPane("left", { showHidden: () => true, rpc, saved } as never)
    await first.load("C:/proj")
    first.setSort("size")
    first.rememberFilter("alpha")
    first.setCursor(1)
    expect(store.sort.get("left")).toBe("size:1")
    expect(store.history.get("left")).toEqual(["alpha"])
    expect(store.cursor.get("left")).toBe("readme.md")

    const second = createPane("left", { showHidden: () => true, rpc, saved } as never)
    await second.load("C:/proj")
    expect(second.sortColumn()).toBe("size")
    expect(second.cursorEntry()?.name).toBe("readme.md")
    second.cycleFilter(-1)
    expect(second.filter()).toBe("alpha")
  })
})

describe("manager interactions (#4-#6)", () => {
  function makeCtx() {
    const calls: string[] = []
    const clipboard = { writeText: vi.fn(async () => undefined) }
    Object.defineProperty(globalThis.navigator, "clipboard", { value: clipboard, configurable: true })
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
            fsList: (input: { path: string }) =>
              Promise.resolve(input.path === "C:/proj" ? { entries, parent: "", home: "", truncated: false } : { entries: [], parent: "", home: "", truncated: false }),
            fsDetails: (input: { paths: string[] }) =>
              Promise.resolve({ entries: input.paths.map((path) => ({ path, size: 1, mtimeMs: 1, birthtimeMs: 1, readonly: false, isFile: true, isDirectory: false })) }),
            gitStatus: () => Promise.resolve({ changes: [] }),
            diskFree: () => Promise.resolve({ free: 1, total: 2 }),
            fsMkdir: (input: { path: string }) => {
              calls.push("fsMkdir")
              return Promise.resolve({ ok: true })
            },
            fsCopy: () => Promise.resolve({ results: [] }),
            fsMove: () => Promise.resolve({ results: [] }),
          }
          api.events = { on: () => () => {} }
          return api
        },
      },
      stores: {
        prefs: {
          value: { showHidden: false, paneSort: {}, paneFilterHistory: {}, paneCursor: {}, lastSearch: "", lastPaths: {}, recentFiles: [] },
          update: (fn: (draft: Record<string, unknown>) => void) => fn(ctx.stores.prefs.value),
        },
      },
      dialogs: {
        confirm: vi.fn(async () => true),
        prompt: vi.fn(async () => "newdir"),
        alert: vi.fn(async () => {}),
        open: vi.fn((renderFn: (dialog: unknown) => unknown) => {
          const handle = { close: vi.fn() }
          renderFn(handle)
          return handle
        }),
      },
      desktop: { os: "windows" },
      ui: {},
    }
    return { ctx, calls, clipboard }
  }

  it("double click on empty space creates a folder (#4)", async () => {
    const { ctx, calls } = makeCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(6))
    const pane = el.querySelectorAll(".exp-pane")[0] as HTMLElement
    pane.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    await vi.waitFor(() => expect(calls).toContain("fsMkdir"))
  })

  it("Ctrl+L focuses the quick filter (#5)", async () => {
    const { ctx } = makeCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(6))
    const container = el.querySelector(".exp-manager")!
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "l", ctrlKey: true }))
    await vi.waitFor(() => {
      expect((document.activeElement as HTMLElement).classList.contains("exp-filter")).toBe(true)
    })
  })

  it("context menu copies path (#6)", async () => {
    const { ctx, clipboard } = makeCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(6))
    const row = el.querySelectorAll(".exp-row")[2] as HTMLElement // readme.md (dirs first, then alpha.txt)
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 10, clientY: 10 }))
    await vi.waitFor(() => expect(document.querySelector(".exp-context-menu")).toBeTruthy())
    const group = Array.from(document.querySelectorAll(".exp-context-item")).find((node) =>
      node.querySelector(".exp-context-label")?.textContent === "menu.clipboard",
    ) as HTMLElement
    group.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }))
    const item = Array.from(document.querySelectorAll(".exp-context-sub .exp-context-item")).find((node) =>
      node.textContent?.includes("menu.copyPath"),
    ) as HTMLElement
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled())
    expect(clipboard.writeText.mock.calls[0][0]).toBe(entries[1].path)
  })
})

describe("viewers (#10, #11, #16)", () => {
  function viewerCtx(text: string, files: string[]) {
    return {
      id: "explorer",
      t: (key: string) => key,
      locale: { locale: () => "en", direction: () => "ltr" },
      toast: { show: vi.fn() },
      layout: { open: vi.fn(), close: vi.fn(), state: () => "closed" },
      sessions: { list: () => [session], current: () => session },
      client: {
        rpc: () => {
          const api: Record<string, unknown> = {
            fsReadText: () => Promise.resolve({ text, encoding: "utf-8", size: text.length, truncated: false }),
            projectFiles: () => Promise.resolve({ files, truncated: false }),
          }
          api.events = { on: () => () => {} }
          return api
        },
      },
      stores: { prefs: { value: { viewerFontSize: 13, viewerWrap: false, recentFiles: [], lastPaths: {} } } },
      desktop: { os: "windows" },
      ui: {},
    }
  }

  it("csv sorts by column (#10)", async () => {
    const ctx = viewerCtx("b,2\na,1\nc,3", [])
    setMockCtx(ctx)
    const el = mount(() => <CsvViewer path="C:/proj/x.csv" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-table-row").length).toBe(3))
    const header = el.querySelectorAll(".exp-table-head")[0] as HTMLElement
    header.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => {
      const names = Array.from(el.querySelectorAll(".exp-table-row")).slice(1).map((row) => (row.textContent ?? "").trim()[0])
      expect(names).toEqual(["a", "c"])
    })
  })

  it("json collapses nodes (#11)", async () => {
    const ctx = viewerCtx('{\n  "a": {\n    "b": 1\n  }\n}', [])
    setMockCtx(ctx)
    const el = mount(() => <JsonViewer path="C:/proj/x.json" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-json-line").length).toBe(5))
    const secondOpen = el.querySelectorAll(".exp-json-line.open")[1] as HTMLElement
    secondOpen.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-json-line").length).toBe(3))
  })

  it("quick open highlights matched characters (#16)", async () => {
    const ctx = viewerCtx("", ["src/manager.tsx"])
    setMockCtx(ctx)
    const el = mount(() => <QuickOpenView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-quickopen-row").length).toBe(1))
    const input = el.querySelector(".exp-search-input") as HTMLInputElement
    input.value = "mngr"
    input.dispatchEvent(new Event("input", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelector(".exp-quickopen-row b")).toBeTruthy())
  })
})

describe("help keyboard (#18)", () => {
  it("escape closes and arrows move the TOC", () => {
    const close = vi.fn()
    setMockCtx({
      id: "explorer",
      t: (key: string) => key,
      locale: { locale: () => "en", direction: () => "ltr" },
    })
    const el = mount(() => <HelpOverlay onClose={close} />)
    const root = el.querySelector(".exp-help") as HTMLElement
    expect(root).toBeTruthy()
    root.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" }))
    root.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }))
    expect(close).toHaveBeenCalled()
  })
})
