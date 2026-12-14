import { describe, expect, it } from "vitest"
import { parseLine } from "../src/gui/viewer/table.js"
import { highlightLine } from "../src/gui/viewer/highlight.js"
import { extensionOf, kindOf } from "../src/gui/viewer/kind.js"
import { isArchivePath, parentOf, segments, splitArchive } from "../src/gui/paths.js"

describe("paths helpers", () => {
  it("splits segments on both separators", () => {
    expect(segments("C:\\Work\\IA")).toEqual(["C:", "Work", "IA"])
    expect(segments("/a/b/")).toEqual(["a", "b"])
  })

  it("parentOf keeps the separator style", () => {
    expect(parentOf("C:\\Work\\IA\\x.txt")).toBe("C:\\Work\\IA")
    expect(parentOf("/a/b/x.txt")).toBe("/a/b")
    expect(parentOf("C:\\")).toBe("")
  })

  it("detects and splits archive paths", () => {
    expect(isArchivePath("C:\\z\\a.zip")).toBe(true)
    expect(isArchivePath("a.zip/inner/b.txt")).toBe(true)
    expect(isArchivePath("a.txt")).toBe(false)
    expect(splitArchive("a.zip/inner/b.txt")).toEqual({ archive: "a.zip", inner: "inner/b.txt" })
    expect(splitArchive("plain.txt")).toBeUndefined()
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