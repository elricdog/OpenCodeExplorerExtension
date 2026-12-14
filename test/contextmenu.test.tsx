import { render } from "solid-js/web"
import { afterEach, describe, expect, it, vi } from "vitest"
import { setMockCtx } from "./mocks/plugin-gui.js"
import { ManagerView } from "../src/gui/manager.js"
import type { FsEntry } from "../src/rpc.js"

const session = { id: "ses_1", directory: "C:/proj" }

const entries: FsEntry[] = [
  { name: "docs", path: "C:\\proj\\docs", type: "directory", hidden: false },
  { name: "readme.md", path: "C:\\proj\\readme.md", type: "file", hidden: false },
]

function makeCtx() {
  const calls: string[] = []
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
          fsCopy: (input: unknown) => {
            calls.push("fsCopy")
            return Promise.resolve({ results: [] })
          },
          fsMove: (input: unknown) => {
            calls.push("fsMove")
            return Promise.resolve({ results: [] })
          },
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
      prompt: vi.fn(async () => "n"),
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
  return { ctx, calls }
}

const disposers: (() => void)[] = []

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
  document.body.innerHTML = ""
})

describe("ManagerView context menu", () => {
  it("opens on right click over a row and lists the file actions", async () => {
    const { ctx } = makeCtx()
    setMockCtx(ctx)
    const el = document.createElement("div")
    document.body.append(el)
    disposers.push(render(() => <ManagerView session={session} />, el))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement // readme.md in the left pane
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 100, clientY: 100 }))
    await vi.waitFor(() => expect(document.querySelector(".exp-context-menu")).toBeTruthy())
    const labels = Array.from(document.querySelectorAll(".exp-context-label")).map((node) => node.textContent)
    expect(labels).toContain("menu.open")
    expect(labels).toContain("menu.edit")
    expect(labels).toContain("menu.clipboard")
    expect(labels).toContain("menu.fileGroup")
    expect(labels).toContain("menu.gitGroup")
    expect(labels).toContain("menu.shellGroup")
    expect(document.querySelectorAll(".exp-context-separator").length).toBeGreaterThanOrEqual(2)
  })

  it("copies and pastes through the internal clipboard", async () => {
    const { ctx, calls } = makeCtx()
    setMockCtx(ctx)
    const el = document.createElement("div")
    document.body.append(el)
    disposers.push(render(() => <ManagerView session={session} />, el))
    await vi.waitFor(() => expect(el.querySelectorAll(".exp-row").length).toBe(4))
    const container = el.querySelector(".exp-manager")!
    const row = el.querySelectorAll(".exp-row")[1] as HTMLElement
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 10, clientY: 10 }))
    await vi.waitFor(() => expect(document.querySelector(".exp-context-menu")).toBeTruthy())
    const openGroup = (group: string) => {
      const item = Array.from(document.querySelectorAll(".exp-context-item")).find(
        (node) => node.querySelector(".exp-context-label")?.textContent === group,
      ) as HTMLElement
      item.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }))
    }
    const clickLeaf = (label: string) => {
      const leaf = Array.from(document.querySelectorAll(".exp-context-sub .exp-context-item")).find((node) =>
        node.textContent?.includes(label),
      ) as HTMLElement
      leaf.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    }
    openGroup("menu.clipboard")
    clickLeaf("menu.copy")
    // Paste into the right pane through the menu of the right pane.
    const rightRow = el.querySelectorAll(".exp-pane")[1].querySelectorAll(".exp-row")[0] as HTMLElement
    rightRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2, clientX: 10, clientY: 10 }))
    await vi.waitFor(() => expect(document.querySelector(".exp-context-menu")).toBeTruthy())
    openGroup("menu.clipboard")
    clickLeaf("menu.paste")
    await vi.waitFor(() => expect(calls).toContain("fsCopy"))
  })
})
