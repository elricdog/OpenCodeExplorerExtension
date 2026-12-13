import { render } from "solid-js/web"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setMockCtx } from "./mocks/plugin-gui.js"
import { ManagerView } from "../src/gui/manager.js"
import { SearchView } from "../src/gui/search.js"
import { QuickOpenView } from "../src/gui/quickopen.js"
import { QuickView } from "../src/gui/quickview.js"
import type { FsEntry } from "../src/rpc.js"

const session = {
  id: "ses_1",
  directory: "C:/proj",
  key: "k",
  tab: "t",
  server: { id: "s" },
  pending: false,
  location: undefined,
  visit: {},
}

const dir = (name: string, path: string): FsEntry => ({ name, path, type: "directory", hidden: false })
const file = (name: string, path: string, hidden = false): FsEntry => ({ name, path, type: "file", hidden })

// fsList yields native (backslash) paths on Windows; gitStatus yields slash
// paths â€” the pane must match markers across both formats.
const listings: Record<string, { entries: FsEntry[]; parent: string; home: string; truncated: boolean }> = {
  "C:/proj": {
    entries: [dir("docs", "C:\\proj\\docs"), file("readme.md", "C:\\proj\\readme.md"), file(".env", "C:\\proj\\.env", true)],
    parent: "",
    home: "C:/home",
    truncated: false,
  },
}

function makeCtx(overrides: Record<string, (input: never) => Promise<unknown>> = {}) {
  const calls: { method: string; input: unknown }[] = []
  const handlers: Record<string, (input: never) => Promise<unknown>> = {
    fsList: ((input: { path: string }) => Promise.resolve(listings[input.path] ?? { entries: [], parent: "", home: "", truncated: false })) as never,
    fsDetails: ((input: { paths: string[] }) =>
      Promise.resolve({
        entries: input.paths.map((path) => ({
          path,
          size: 10,
          mtimeMs: 1,
          birthtimeMs: 1,
          readonly: false,
          isFile: true,
          isDirectory: false,
        })),
      })) as never,
    gitStatus: (async () => ({ changes: [{ path: "C:/proj/readme.md", status: "modified" }] })) as never,
    searchInFiles: ((input: { query: string }) =>
      Promise.resolve({
        results: [
          {
            path: "C:/proj/a.ts",
            relative: "a.ts",
            line: 1,
            column: 1,
            text: `x ${input.query} y`,
            matchStart: 2,
            matchEnd: 2 + input.query.length,
          },
        ],
        scanned: 1,
        truncated: false,
      })) as never,
    projectFiles: (async () => ({ files: ["src/a.ts", "src/manager.tsx", "readme.md"], truncated: false })) as never,
    fsDelete: ((input: { paths: string[] }) =>
      Promise.resolve({ results: input.paths.map((path) => ({ path, ok: true })) })) as never,
    fsReadText: (async () => ({ text: "line1\nline2", encoding: "utf-8", size: 11, truncated: false })) as never,
    ...overrides,
  }
  const client = {
    rpc: () => {
      const api: Record<string, unknown> = {}
      for (const method of Object.keys(handlers)) {
        api[method] = (input: unknown) => {
          calls.push({ method, input })
          return handlers[method](input as never)
        }
      }
      api.events = { on: () => () => {} }
      return api
    },
  }
  const ctx = {
    id: "explorer",
    t: (key: string) => key,
    plural: (key: string, count: number) => `${count} ${key}`,
    toast: { show: vi.fn() },
    layout: {
      open: vi.fn(),
      close: vi.fn(),
      state: () => "closed",
      side: { opened: () => false, toggle: () => {}, menu: () => [], width: () => undefined, resize: () => {} },
    },
    sessions: { list: () => [session], current: () => session },
    client,
    stores: {
      prefs: {
        value: { showHidden: false, paneSort: {}, paneFilterHistory: {}, paneCursor: {}, lastSearch: "", lastPaths: {}, recentFiles: [] },
        update: (fn: (draft: Record<string, unknown>) => void) => fn(ctx.stores.prefs.value),
      },
    },
    dialogs: {
      confirm: vi.fn(async () => true),
      prompt: vi.fn(async () => "n"),
      alert: vi.fn(async () => {}),
      select: vi.fn(async () => undefined),
    },
    desktop: { os: "windows" },
  }
  return { ctx, calls }
}

const disposers: (() => void)[] = []

function mount(node: () => unknown): HTMLElement {
  const el = document.createElement("div")
  document.body.append(el)
  disposers.push(render(node as never, el))
  return el
}

function key(el: HTMLElement, target: Element, init: KeyboardEventInit): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }))
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  document.body.innerHTML = ""
})

describe("ManagerView", () => {
  it("renders both panes with the listing and git markers", async () => {
    const { ctx } = makeCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => {
      const rows = el.querySelectorAll(".exp-row")
      expect(rows.length).toBe(4) // two panes Ã— (docs + readme.md); .env hidden
    })
    expect(el.querySelectorAll(".exp-pane").length).toBe(2)
    const marker = el.querySelector(".exp-git-modified")
    expect(marker?.textContent).toBe("M")
  })

  it("moves the cursor with ArrowDown and selects with Space", async () => {
    const { ctx } = makeCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    key(el, container, { key: "ArrowDown" })
    await vi.waitFor(() => {
      const cursor = el.querySelector(".exp-row.cursor")
      expect(cursor?.textContent).toContain("readme.md")
    })
    key(el, container, { key: " " })
    await vi.waitFor(() => {
      const selected = el.querySelector(".exp-row.selected")
      expect(selected?.textContent).toContain("readme.md")
    })
  })

  it("F8 asks for confirmation and deletes the cursor entry", async () => {
    const { ctx, calls } = makeCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    key(el, container, { key: "ArrowDown" }) // cursor â†’ readme.md
    await vi.waitFor(() => expect(el.querySelector(".exp-row.cursor")?.textContent).toContain("readme.md"))
    key(el, container, { key: "F8" })
    await vi.waitFor(() => {
      expect(ctx.dialogs.confirm).toHaveBeenCalled()
      expect(calls.some((call) => call.method === "fsDelete")).toBe(true)
    })
    const deleteCall = calls.find((call) => call.method === "fsDelete")!
    expect((deleteCall.input as { paths: string[] }).paths).toContain("C:\\proj\\readme.md")
  })
})

describe("SearchView", () => {
  it("runs the search on Enter and renders grouped matches", async () => {
    const { ctx, calls } = makeCtx()
    setMockCtx(ctx)
    const el = mount(() => <SearchView session={session} />)
    const input = el.querySelector(".exp-search-input") as HTMLInputElement
    type(input, "needle")
    key(el, input, { key: "Enter" })
    await vi.waitFor(() => {
      expect(calls.some((call) => call.method === "searchInFiles")).toBe(true)
      expect(el.querySelector(".exp-search-file")?.textContent).toContain("a.ts")
    })
    expect(el.querySelector(".exp-search-match b")?.textContent).toBe("needle")
  })
})

describe("QuickOpenView", () => {
  it("filters project files fuzzily", async () => {
    const { ctx } = makeCtx()
    setMockCtx(ctx)
    const el = mount(() => <QuickOpenView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-quickopen-row").length).toBe(3))
    const input = el.querySelector(".exp-search-input") as HTMLInputElement
    type(input, "manager")
    await vi.waitFor(() => {
      const rows = Array.from(el.querySelectorAll(".exp-quickopen-row")).map((row) =>
        row.textContent?.replace(/[☆★]/g, ""),
      )
      expect(rows).toEqual(["src/manager.tsx"])
    })
  })
})

describe("QuickView", () => {
  it("previews the text of the cursor entry", async () => {
    const { ctx } = makeCtx()
    setMockCtx(ctx)
    const entry = () => file("readme.md", "C:/proj/readme.md")
    const el = mount(() => <QuickView entry={entry} open={() => true} />)
    await vi.waitFor(() => {
      expect(el.querySelector(".exp-quickview-text")?.textContent).toContain("line1")
    })
  })
})
