import { createSignal } from "solid-js"
import { render } from "solid-js/web"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setMockCtx } from "./mocks/plugin-gui.js"
import { ManagerView } from "../src/gui/manager.js"
import { CsvViewer } from "../src/gui/viewer/table.js"
import { JsonViewer } from "../src/gui/viewer/json.js"
import { HexViewer } from "../src/gui/viewer/hex.js"
import { ImageViewer } from "../src/gui/viewer/image.js"
import { TextViewer } from "../src/gui/viewer/text.js"
import { SearchView } from "../src/gui/search.js"
import { QuickOpenView } from "../src/gui/quickopen.js"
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

describe("viewers batch 3", () => {
  it("#9/#10 hex goto and base toggle", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <HexViewer path="C:/proj/x.bin" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-hex-ascii-byte").length).toBe(2))
    const goto = el.querySelector(".exp-hex-goto") as HTMLInputElement
    goto.value = "1"
    goto.dispatchEvent(new Event("input", { bubbles: true }))
    goto.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }))
    await vi.waitFor(() => {
      const selected = el.querySelectorAll(".exp-hex-ascii-byte.selected")
      expect(selected.length).toBe(1)
      expect(selected[0].textContent).toBe("B")
    })
    const baseButton = Array.from(el.querySelectorAll(".exp-viewer-actions button")).find((button) =>
      button.textContent === "hex",
    ) as HTMLElement
    baseButton.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(el.querySelector(".exp-hex-offset")?.textContent?.trim()).toBe("0"))
  })

  it("#11/#12 image rotate and dimensions", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <ImageViewer path="C:/proj/x.png" />)
    await vi.waitFor(() => expect(el.querySelector(".exp-viewer-image img")).toBeTruthy())
    const img = el.querySelector(".exp-viewer-image img") as HTMLImageElement
    const rotate = Array.from(el.querySelectorAll(".exp-viewer-bar button")).find((button) =>
      button.textContent === "⟳",
    ) as HTMLElement
    rotate.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(img.style.transform).toContain("rotate(90deg)"))
    img.dispatchEvent(new Event("load"))
    await vi.waitFor(() =>
      expect(Array.from(el.querySelectorAll(".exp-viewer-count")).some((span) => span.textContent?.includes("×"))).toBe(true),
    )
  })

  it("#13 csv shows the row/column count", async () => {
    const { ctx } = managerCtx({
      fsReadText: () => ({ text: "a;b;c\n1;2;3", encoding: "utf-8", size: 11, truncated: false }),
    })
    setMockCtx(ctx)
    const el = mount(() => <CsvViewer path="C:/proj/x.csv" />)
    await vi.waitFor(() => expect(el.querySelector(".exp-viewer-bar")?.textContent).toContain("1×3"))
  })

  it("#14/#15 json collapse all and invalid badge", async () => {
    const { ctx } = managerCtx({
      fsReadText: () => ({ text: '{\n  "a": {\n    "b": 1\n  }\n}', encoding: "utf-8", size: 5, truncated: false }),
    })
    setMockCtx(ctx)
    const el = mount(() => <JsonViewer path="C:/proj/x.json" />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-json-line").length).toBe(5))
    const collapse = Array.from(el.querySelectorAll(".exp-viewer-bar button")).find((button) =>
      button.textContent === "▾",
    ) as HTMLElement
    collapse.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    // Collapse-all hides every node body: only the outermost open line remains.
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-json-line").length).toBe(1))

    const { ctx: ctx2 } = managerCtx({ fsReadText: () => ({ text: "{bad", encoding: "utf-8", size: 4, truncated: false }) })
    setMockCtx(ctx2)
    const el2 = mount(() => <JsonViewer path="C:/proj/y.json" />)
    await vi.waitFor(() => expect(el2.querySelector(".exp-viewer-warn")?.textContent).toBe("json.invalid"))
  })

  it("#18/#19 text reload and mtime", async () => {
    let reads = 0
    const { ctx } = managerCtx({
      fsReadText: () => {
        reads += 1
        return { text: "a\nb", encoding: "utf-8", size: 3, truncated: false }
      },
    })
    setMockCtx(ctx)
    const el = mount(() => <TextViewer path="C:/proj/readme.md" />)
    await vi.waitFor(() => expect(el.querySelector(".exp-viewer-bar")?.textContent).toContain("1970"))
    const reload = Array.from(el.querySelectorAll(".exp-viewer-actions button")).find((button) =>
      button.textContent === "↻",
    ) as HTMLElement
    reload.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => expect(reads).toBe(2))
  })
})

describe("search/quickopen/help batch 3", () => {
  it("#16 search toggles show active state", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <SearchView session={session} />)
    const checkbox = el.querySelector('input[type="checkbox"]') as HTMLInputElement
    checkbox.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await vi.waitFor(() => {
      const label = checkbox.closest("label")
      expect(label?.classList.contains("active")).toBe(true)
    })
  })

  it("#17 quick open Home/End move the cursor", async () => {
    const { ctx } = managerCtx()
    setMockCtx(ctx)
    const el = mount(() => <QuickOpenView session={session} />)
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-quickopen-row").length).toBe(3))
    const container = el.querySelector(".exp-quickopen") as HTMLElement
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "End" }))
    await vi.waitFor(() => {
      const cursor = el.querySelector(".exp-quickopen-row.cursor")
      expect(cursor?.textContent?.replace(/[☆★]/g, "")).toBe("src/c.ts")
    })
    container.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Home" }))
    await vi.waitFor(() => {
      const cursor = el.querySelector(".exp-quickopen-row.cursor")
      expect(cursor?.textContent?.replace(/[☆★]/g, "")).toBe("src/a.ts")
    })
  })

  it("#20 help shows the version", () => {
    setMockCtx({
      id: "explorer",
      t: (key: string) => key,
      locale: { locale: () => "en", direction: () => "ltr" },
    })
    const el = mount(() => <HelpOverlay onClose={() => undefined} />)
    expect(el.querySelector(".exp-help-version")?.textContent).toBe(`v${VERSION}`)
    expect(VERSION).toBe("1.0.0")
  })
})
