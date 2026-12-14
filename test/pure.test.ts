import { describe, expect, it } from "vitest"
import { extensionOf, isArchivePath, parentOf, segments, splitArchive } from "../src/gui/paths.js"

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

  it("extracts the lowercased extension", () => {
    expect(extensionOf("a/b/c.TS")).toBe("ts")
    expect(extensionOf("noext")).toBe("")
  })
})