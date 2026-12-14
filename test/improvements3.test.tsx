import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setMockCtx } from "./mocks/plugin-gui.js"
import { ManagerView } from "../src/gui/manager.js"
import { HelpOverlay } from "../src/gui/help.js"
import { VERSION } from "../src/gui/definition.js"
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
  const [tick, setTick] = createSignal(0)
  const prefsValue: Record<string, unknown> = {
    showHidden: false,
    paneSort: {},
    paneFilterHistory: {},
    paneCursor: {},
    lastSearch: "",
    lastPaths: {},
    recentFiles: [],
    favorites: [],
    viewerFontSize: 13,
    viewerWrap: false,
    editorApp: "code",
    useRecycleBin: false,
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
          fsList: (input: { path: string }) =>
            Promise.resolve(
              input.path === "C:/proj"
                ? { entries, parent: "C:/", home: "C:/home", truncated: false }
                : input.path === "C:/"
                  ? { entries: [], parent: "", home: "C:/home", truncated: false }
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
            Promise.resolve(
              overrides.fsReadText
                ? (overrides.fsReadText as (p: string) => unknown)(input.path)
                : { text: "a\nb", encoding: "utf-8", size: 3, truncated: false },
            ),
          fsReadBytes: () => Promise.resolve({ data: "QUI=", size: 2, start: 0, end: 2 }),
          fsStat: () => Promise.resolve({ mtimeMs: 1 }),
          gitStatus: () => Promise.resolve({ changes: [] }),
          diskFree: () => Promise.resolve({ free: 1, total: 2 }),
          projectFiles: () => Promise.resolve({ files: ["src/a.ts", "src/b.ts", "src/c.ts"], truncated: false }),
          searchInFiles: () => Promise.resolve({ results: [], scanned: 0, truncated: false }),
          fsCopy: () => Promise.resolve({ results: [] }),
          fsMove: () => Promise.resolve({ results: [] }),
          fsMkdir: () => Promise.resolve({ ok: true }),
          fsDelete: (input: { paths: string[] }) => {
            calls.push("fsDelete")
            return Promise.resolve({ results: input.paths.map((path) => ({ path, ok: true })) })
          },
          recycle: () => {
            calls.push("recycle")
            return Promise.resolve({ results: [] })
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
  return { ctx, clipboard, calls }
}

describe("manager keys batch 3", () => {
  it("#1 F9 toggles hidden files", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "F9" }))
    await vi.waitFor(() => expect(ctx.stores.prefs.value.showHidden).toBe(true))
  })

  it("#2 Alt+Enter opens properties", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", altKey: true }))
    await vi.waitFor(() => expect(ctx.dialogs.open).toHaveBeenCalled())
  })

  it("#3 Alt+Up goes up, Alt+Home goes home", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowUp", altKey: true }))
    await vi.waitFor(() => {
      const input = el.querySelector(".exp-path-input") as HTMLInputElement
      expect(input.value).toBe("C:/")
    })
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Home", altKey: true }))
    await vi.waitFor(() => {
      const input = el.querySelector(".exp-path-input") as HTMLInputElement
      expect(input.value).toContain("home")
    })
  })

  it("#4 Ctrl+D bookmarks the folder", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "d", ctrlKey: true }))
    await vi.waitFor(() => expect((ctx.stores.prefs.value.favorites as unknown[]).length).toBe(1))
  })

  it("#5 Shift+Delete deletes permanently", async () => {
    const { ctx, calls } = managerCtx()
    ctx.stores.prefs.value.useRecycleBin = true
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Delete", shiftKey: true }))
    await vi.waitFor(() => expect(calls).toContain("fsDelete"))
    expect(calls).not.toContain("recycle")
  })
})

describe("pane interactions batch 3", () => {
  it("#6 middle click copies the path", async () => {
    const { ctx, clipboard } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 1 }))
    await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled())
    expect(clipboard.writeText.mock.calls[0][0]).toBe(entries[1].path)
  })

  it("#7 alt click selects a range", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const rows = el.querySelectorAll(".exp-row")
    ;(rows[0] as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }))
    ;(rows[1] as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row.selected").length).toBe(2))
  })

  it("#8 footer shows the sort column", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ManagerView session={session} />)
    await vi.waitFor(() => expect(el.querySelector(".exp-pane-sort")?.textContent).toContain("column.name"))
    expect(el.querySelector(".exp-pane-sort")?.textContent).toContain("▲")
  })
})

describe("search/quickopen/help batch 3", () => {
  it("#20 help shows the version", () => {
    setMockCtx({
      id: "explorer",
      t: (key: string) => key,
      locale: { locale: () => "en", direction: () => "ltr" },
    })
    const el = mount(() => <HelpOverlay onClose={() => undefined} />)
    expect(el.querySelector(".exp-help-version")?.textContent).toBe(`v${VERSION}`)
    expect(VERSION).toBe("2.0.1")
  })
})
