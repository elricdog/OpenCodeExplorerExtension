import { execFileSync } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  archiveExtractImpl,
  archiveListImpl,
  dirSizeImpl,
  findDuplicatesImpl,
  fsTreeImpl,
  gitStageImpl,
  replaceInFilesImpl,
  recycleListImpl,
} from "../src/server-ops.js"

let root: string

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "explorer-ops-"))
  await fs.writeFile(path.join(root, "a.txt"), "foo foo\nbar\n")
  await fs.writeFile(path.join(root, "b.txt"), "foo\n")
  await fs.mkdir(path.join(root, "sub", "inner"), { recursive: true })
  await fs.writeFile(path.join(root, "sub", "inner", "c.txt"), "hello")
  await fs.writeFile(path.join(root, "dup1.bin"), "same")
  await fs.writeFile(path.join(root, "dup2.bin"), "same")
})

afterAll(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe("replaceInFiles", () => {
  it("previews without writing and applies with backup", async () => {
    const preview = await replaceInFilesImpl({ query: "foo", replacement: "bar", directory: root })
    expect(preview.results.length).toBe(2)
    expect(preview.results[0].count).toBeGreaterThanOrEqual(1)
    expect(await fs.readFile(path.join(root, "a.txt"), "utf8")).toBe("foo foo\nbar\n")

    const applied = await replaceInFilesImpl({ query: "foo", replacement: "bar", directory: root, apply: true, backup: true })
    expect(applied.results.length).toBe(2)
    expect(await fs.readFile(path.join(root, "a.txt"), "utf8")).toBe("bar bar\nbar\n")
    expect(await fs.readFile(path.join(root, "a.txt.bak"), "utf8")).toBe("foo foo\nbar\n")
    await fs.rm(path.join(root, "a.txt.bak"), { force: true })
    await fs.rm(path.join(root, "b.txt"), { force: true })
  })

  it("rejects an invalid regex", async () => {
    const result = await replaceInFilesImpl({ query: "([", directory: root, isRegex: true })
    expect(result.error).toBeTruthy()
  })
})

describe("dirSize", () => {
  it("sums files recursively", async () => {
    const result = await dirSizeImpl(root)
    expect(result.files).toBeGreaterThanOrEqual(3)
    expect(result.size).toBeGreaterThan(0)
    expect(result.error).toBeUndefined()
  })
})

describe("findDuplicates", () => {
  it("groups identical files", async () => {
    const result = await findDuplicatesImpl(root)
    const group = result.groups.find((g) => g.paths.length === 2)
    expect(group).toBeTruthy()
    expect(group?.size).toBe(4)
  })
})

describe("fsTree", () => {
  it("lists nested entries with depth", async () => {
    const result = await fsTreeImpl(root, 2)
    const inner = result.entries.find((entry) => entry.name === "inner")
    expect(inner).toBeTruthy()
    expect(inner?.depth).toBe(1)
    expect(result.entries.some((entry) => entry.name === "a.txt")).toBe(true)
  })
})

describe("archives", () => {
  let zip: string

  beforeAll(() => {
    zip = path.join(root, "sample.zip")
    const source = path.join(root, "a.txt")
    execFileSync("tar", ["-a", "-cf", zip, "-C", root, "a.txt"], { windowsHide: true })
  })

  it("lists and extracts", async () => {
    const listed = await archiveListImpl(zip)
    expect(listed.entries).toContain("a.txt")
    const dest = path.join(root, "extracted")
    const extracted = await archiveExtractImpl(zip, dest)
    expect(extracted.ok).toBe(true)
    expect(await fs.readFile(path.join(dest, "a.txt"), "utf8")).toBeTruthy()
  })

  it("reports an error for a non-archive", async () => {
    const result = await archiveListImpl(path.join(root, "a.txt"))
    expect(result.error).toBeTruthy()
  })
})

describe("gitStage", () => {
  it("stages and unstages in a temp repo", async () => {
    const repo = path.join(root, "repo")
    await fs.mkdir(repo, { recursive: true })
    const run = (args: string[]) => execFileSync("git", args, { cwd: repo, windowsHide: true })
    run(["init", "-q"])
    run(["config", "user.email", "t@t.t"])
    run(["config", "user.name", "t"])
    await fs.writeFile(path.join(repo, "f.txt"), "one")
    run(["add", "f.txt"])
    run(["commit", "-qm", "init"])
    await fs.writeFile(path.join(repo, "f.txt"), "two")
    const staged = await gitStageImpl(repo, [path.join(repo, "f.txt")], true)
    expect(staged.ok).toBe(true)
    const unstaged = await gitStageImpl(repo, [path.join(repo, "f.txt")], false)
    expect(unstaged.ok).toBe(true)
  })
})

describe("recycleList", () => {
  it("returns entries or a readable error without throwing", async () => {
    const result = await recycleListImpl()
    expect(Array.isArray(result.entries)).toBe(true)
  })
})