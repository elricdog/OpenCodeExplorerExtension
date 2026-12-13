import { describe, expect, it } from "vitest"
import { createPane, formatDate, formatSize } from "../src/gui/paneState.js"
import type { FsDetailsEntry, FsEntry, FsListResult } from "../src/rpc.js"

const dir = (name: string, path: string): FsEntry => ({ name, path, type: "directory", hidden: false })
const file = (name: string, path: string, hidden = false): FsEntry => ({ name, path, type: "file", hidden })

function mockRpc(listings: Record<string, FsListResult>) {
  const calls: { method: string; input: Record<string, unknown> }[] = []
  const rpc = async (method: string, input: Record<string, unknown>) => {
    calls.push({ method, input })
    if (method === "fsList") return listings[String(input.path)]
    if (method === "fsDetails") {
      const entries: FsDetailsEntry[] = (input.paths as string[]).map((path) => ({
        path,
        size: 1024,
        mtimeMs: 1_700_000_000_000,
        birthtimeMs: 1_700_000_000_000,
        readonly: false,
        isFile: true,
        isDirectory: false,
      }))
      return { entries }
    }
    throw new Error(`unexpected method ${method}`)
  }
  return { rpc, calls }
}

const root: FsListResult = {
  entries: [dir("docs", "C:/proj/docs"), file("readme.md", "C:/proj/readme.md"), file(".env", "C:/proj/.env", true)],
  parent: "",
  home: "C:/home",
  truncated: false,
}

const docs: FsListResult = {
  entries: [file("a.txt", "C:/proj/docs/a.txt"), file("b.txt", "C:/proj/docs/b.txt")],
  parent: "C:/proj",
  home: "C:/home",
  truncated: false,
}

function setup(showHidden = false) {
  const { rpc, calls } = mockRpc({ "C:/proj": root, "C:/proj/docs": docs })
  const pane = createPane("left", { showHidden: () => showHidden, rpc })
  return { pane, calls }
}

describe("createPane", () => {
  it("loads a directory and exposes parent/home", async () => {
    const { pane } = setup()
    await pane.load("C:/proj")
    expect(pane.path()).toBe("C:/proj")
    expect(pane.entries().map((entry) => entry.name)).toEqual(["docs", "readme.md"])
    expect(pane.parent()).toBe("")
    expect(pane.home()).toBe("C:/home")
    expect(pane.error()).toBeUndefined()
  })

  it("hides dot-files unless showHidden is on", async () => {
    const hidden = setup(true)
    await hidden.pane.load("C:/proj")
    // Directories first, then files by name (the default sort column).
    expect(hidden.pane.entries().map((entry) => entry.name)).toEqual(["docs", ".env", "readme.md"])
  })

  it("sorts by column and toggles direction", async () => {
    const { pane } = setup(true)
    await pane.load("C:/proj")
    // The default column is name/ascending; setSort on it flips to descending.
    pane.setSort("name")
    expect(pane.entries().map((entry) => entry.name)).toEqual(["docs", "readme.md", ".env"])
    pane.setSort("name")
    expect(pane.entries().map((entry) => entry.name)).toEqual(["docs", ".env", "readme.md"])
    pane.setSort("size")
    expect(pane.sortColumn()).toBe("size")
    expect(pane.sortDirection()).toBe(1)
  })

  it("filters entries by name (case-insensitive)", async () => {
    const { pane } = setup()
    await pane.load("C:/proj")
    pane.setFilter("DOC")
    expect(pane.entries().map((entry) => entry.name)).toEqual(["docs"])
    pane.setFilter("")
    expect(pane.entries().length).toBe(2)
  })

  it("moves the cursor with clamping", async () => {
    const { pane } = setup()
    await pane.load("C:/proj")
    expect(pane.cursor()).toBe(0)
    pane.moveCursor(1)
    expect(pane.cursor()).toBe(1)
    pane.moveCursor(-10)
    expect(pane.cursor()).toBe(0)
    pane.goBottom()
    expect(pane.cursor()).toBe(pane.entries().length - 1)
    pane.goTop()
    expect(pane.cursor()).toBe(0)
  })

  it("selects, toggles and clears selection", async () => {
    const { pane } = setup()
    await pane.load("C:/proj")
    pane.toggleSelect(0)
    expect(pane.selected().size).toBe(1)
    pane.toggleSelect(0)
    expect(pane.selected().size).toBe(0)
    pane.selectAll()
    expect(pane.selected().size).toBe(pane.entries().length)
    pane.clearSelection()
    expect(pane.selected().size).toBe(0)
  })

  it("selectedEntries falls back to the cursor entry", async () => {
    const { pane } = setup()
    await pane.load("C:/proj")
    pane.setCursor(1)
    expect(pane.selectedEntries().map((entry) => entry.name)).toEqual(["readme.md"])
    pane.toggleSelect(0)
    expect(pane.selectedEntries().map((entry) => entry.name)).toEqual(["docs"])
  })

  it("navigates into a directory and back through history", async () => {
    const { pane } = setup()
    await pane.load("C:/proj")
    await pane.cd(pane.entries()[0])
    expect(pane.path()).toBe("C:/proj/docs")
    expect(pane.entries().map((entry) => entry.name)).toEqual(["a.txt", "b.txt"])
    expect(pane.canBack()).toBe(true)
    await pane.back()
    expect(pane.path()).toBe("C:/proj")
    expect(pane.canForward()).toBe(true)
    await pane.forward()
    expect(pane.path()).toBe("C:/proj/docs")
  })

  it("up goes to the parent directory", async () => {
    const { pane } = setup()
    await pane.load("C:/proj/docs")
    await pane.up()
    expect(pane.path()).toBe("C:/proj")
  })

  it("surfaces listing errors", async () => {
    const { rpc } = mockRpc({})
    const pane = createPane("left", { showHidden: () => false, rpc })
    await pane.load("C:/missing")
    expect(pane.error()).toBeDefined()
  })

  it("loads details for the listed entries", async () => {
    const { pane, calls } = setup()
    await pane.load("C:/proj")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls.some((call) => call.method === "fsDetails")).toBe(true)
    expect(pane.details().size).toBeGreaterThan(0)
  })
})

describe("formatters", () => {
  it("formats sizes", () => {
    expect(formatSize(512)).toBe("512 B")
    expect(formatSize(2048)).toBe("2.0 KB")
    expect(formatSize(5 * 1024 * 1024)).toBe("5.0 MB")
  })

  it("formats dates (empty for 0)", () => {
    expect(formatDate(0)).toBe("")
    expect(formatDate(1_700_000_000_000)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  })
})