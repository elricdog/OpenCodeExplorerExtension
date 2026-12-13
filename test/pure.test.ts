import { describe, expect, it } from "vitest"
import { parseLine } from "../src/gui/viewer/table.js"
import { highlightLine } from "../src/gui/viewer/highlight.js"
import { extensionOf, kindOf } from "../src/gui/viewer/kind.js"
import { fuzzyScore } from "../src/gui/quickopen.js"

describe("fuzzyScore", () => {
  it("matches subsequences with gaps", () => {
    expect(fuzzyScore("src/manager.tsx", "manager")).toBeDefined()
    expect(fuzzyScore("src/manager.tsx", "mngr")).toBeDefined()
    expect(fuzzyScore("src/manager.tsx", "srcmngr")).toBeDefined()
  })

  it("rejects non-subsequences", () => {
    expect(fuzzyScore("src/a.ts", "manager")).toBeUndefined()
    expect(fuzzyScore("readme.md", "xyz")).toBeUndefined()
  })

  it("ranks tighter matches higher", () => {
    const tight = fuzzyScore("manager.tsx", "manager")!
    const gappy = fuzzyScore("src/manager.tsx", "manager")!
    expect(tight).toBeGreaterThan(gappy)
  })
})

describe("parseLine (CSV/TSV)", () => {
  it("splits simple lines", () => {
    expect(parseLine("a,b,c", ",")).toEqual(["a", "b", "c"])
    expect(parseLine("a\tb", "\t")).toEqual(["a", "b"])
  })

  it("honors quoted fields and escaped quotes", () => {
    expect(parseLine('"a,b",c', ",")).toEqual(["a,b", "c"])
    expect(parseLine('"say ""hi""",b', ",")).toEqual(['say "hi"', "b"])
  })

  it("keeps empty trailing fields", () => {
    expect(parseLine("a,,b", ",")).toEqual(["a", "", "b"])
  })
})

describe("highlightLine", () => {
  it("escapes HTML", () => {
    expect(highlightLine("<script>alert(1)</script>")).not.toContain("<script>")
    expect(highlightLine("<b>")).toBe("&lt;b&gt;")
  })

  it("wraps keywords, strings, numbers and comments", () => {
    expect(highlightLine('const s = "str"')).toContain('class="hl-string"')
    expect(highlightLine('let x = 42')).toContain('class="hl-number"')
    expect(highlightLine('// note')).toContain('class="hl-comment"')
    expect(highlightLine('if (x)')).toContain('class="hl-keyword"')
  })
})

describe("kindOf", () => {
  it("maps extensions to viewer kinds", () => {
    expect(extensionOf("a/b/c.TS")).toBe("ts")
    expect(kindOf("x.ts")).toBe("text")
    expect(kindOf("x.md")).toBe("markdown")
    expect(kindOf("x.png")).toBe("image")
    expect(kindOf("x.csv")).toBe("csv")
    expect(kindOf("x.json")).toBe("json")
    expect(kindOf("x.bin")).toBe("hex")
    expect(kindOf("noext")).toBe("hex")
  })
})