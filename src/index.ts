import { Plugin } from "@opencode/plugin"
import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import {
  Explorer,
  type FsDetailsEntry,
  type FsDetailsResult,
  type FsEntry,
  type FsListResult,
  type FsOpItemResult,
  type FsOpResult,
  type FsReadBytesResult,
  type FsReadTextResult,
  type FsStatResult,
} from "./rpc.js"

const execFileAsync = promisify(execFile)

/** Directories that are never descended into by the `project_tree` tool. */
const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  ".cache",
  "target",
  "vendor",
])

const MAX_TREE_ENTRIES = 50
const MAX_TREE_DEPTH_DEFAULT = 3
const MAX_TREE_DEPTH_LIMIT = 8

interface DirentLike {
  name: string
  isDirectory(): boolean
  isFile(): boolean
}

function compareByName(a: DirentLike, b: DirentLike): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
}

/**
 * Builds a compact, indented tree of `relDir` inside `root`.
 * Directories come first, ignored directories are skipped, and each directory
 * lists at most `MAX_TREE_ENTRIES` entries.
 */
async function buildTree(root: string, relDir: string, maxDepth: number, depth = 0, prefix = ""): Promise<string> {
  const absolute = path.resolve(root, relDir)
  let entries: DirentLike[]
  try {
    entries = (await fs.readdir(absolute, { withFileTypes: true })) as DirentLike[]
  } catch {
    return `${prefix}(cannot read ${relDir || "."})`
  }

  const directories = entries
    .filter((entry) => entry.isDirectory() && !IGNORED_DIRECTORIES.has(entry.name))
    .sort(compareByName)
  const files = entries.filter((entry) => entry.isFile()).sort(compareByName)
  const shown = [...directories, ...files]
  const limited = shown.slice(0, MAX_TREE_ENTRIES)
  const lines: string[] = []

  for (const [index, entry] of limited.entries()) {
    const last = index === limited.length - 1
    const branch = last ? "└─ " : "├─ "
    const childPrefix = `${prefix}${last ? "   " : "│  "}`
    lines.push(`${prefix}${branch}${entry.name}${entry.isDirectory() ? "/" : ""}`)

    if (entry.isDirectory()) {
      if (depth + 1 < maxDepth) {
        lines.push(await buildTree(root, path.join(relDir, entry.name), maxDepth, depth + 1, childPrefix))
      } else {
        lines.push(`${childPrefix}…`)
      }
    }
  }

  if (shown.length > limited.length) {
    lines.push(`${prefix}… (+${shown.length - limited.length} more)`)
  }

  return lines.join("\n")
}

/** Normalizes a Windows or POSIX relative path to slash-separated form. */
function toSlashPath(value: string): string {
  return value.split("\\").join("/")
}

/** Returns the workspace-relative path of `target` inside `root`, or null when outside. */
function relativeInside(root: string, target: string): string | null {
  const resolvedRoot = path.resolve(root)
  const resolvedTarget = path.resolve(target)
  const relative = path.relative(resolvedRoot, resolvedTarget)
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null
  return toSlashPath(relative)
}

const MAX_FS_ENTRIES = 2000

/** Cache of the Windows drive list; drives change rarely. */
let driveCache: { at: number; entries: FsEntry[] } | undefined
const DRIVE_CACHE_MS = 30_000

/**
 * Lists Windows drives with .NET DriveInfo (fast, no per-letter probing).
 * Falls back to parallel `fs.stat` with a per-drive timeout when PowerShell
 * is unavailable, so disconnected network drives cannot hang the request.
 */
async function listDrives(): Promise<FsEntry[]> {
  if (process.platform !== "win32") {
    return [{ name: "/", path: "/", type: "directory", hidden: false }]
  }

  if (driveCache && Date.now() - driveCache.at < DRIVE_CACHE_MS) return driveCache.entries

  let entries: FsEntry[] | undefined

  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", "[System.IO.DriveInfo]::GetDrives() | ForEach-Object { $_.Name }"],
      { timeout: 8000, windowsHide: true },
    )
    const names = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    if (names.length > 0) {
      entries = names.map((name) => ({
        name: name.replace(/[\\\/]$/, ""),
        path: name,
        type: "directory" as const,
        hidden: false,
      }))
    }
  } catch {
    entries = undefined
  }

  if (!entries) {
    const letters = Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index))
    const found = await Promise.all(
      letters.map(async (letter): Promise<FsEntry | undefined> => {
        const root = `${letter}:\\`
        try {
          await Promise.race([
            fs.stat(root),
            new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 600)),
          ])
          return { name: `${letter}:`, path: root, type: "directory" as const, hidden: false }
        } catch {
          return undefined
        }
      }),
    )
    entries = found.filter((entry): entry is FsEntry => entry !== undefined)
  }

  const result = entries
  driveCache = { at: Date.now(), entries: result }
  return result
}

function compareEntries(a: FsEntry, b: FsEntry): number {
  if (a.type !== b.type) return a.type === "directory" ? -1 : 1
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
}

/**
 * Lists drives (Windows) or the root, or the entries of an absolute directory.
 * Never throws: problems are returned as a readable `error`.
 */
async function listDirectory(requested: string): Promise<FsListResult> {
  const home = os.homedir()
  const isWindows = process.platform === "win32"
  const base: FsListResult = { entries: [], parent: "", home, truncated: false }

  try {
    if (!requested) {
      const entries = await listDrives()
      return { ...base, entries }
    }

    const stat = await fs.stat(requested)
    if (!stat.isDirectory()) return { ...base, error: "Not a directory." }

    const dirents = await fs.readdir(requested, { withFileTypes: true })
    const entries: FsEntry[] = []
    let truncated = false

    for (const dirent of dirents) {
      if (entries.length >= MAX_FS_ENTRIES) {
        truncated = true
        break
      }
      let type: FsEntry["type"] = "file"
      if (dirent.isDirectory()) type = "directory"
      else if (dirent.isSymbolicLink()) {
        try {
          type = (await fs.stat(path.join(requested, dirent.name))).isDirectory() ? "directory" : "file"
        } catch {
          type = "file"
        }
      }
      entries.push({
        name: dirent.name,
        path: path.join(requested, dirent.name),
        type,
        hidden: dirent.name.startsWith("."),
      })
    }

    entries.sort(compareEntries)

    let parent = ""
    if (!(isWindows && /^[A-Za-z]:[\\\/]?$/.test(requested))) {
      const computed = path.dirname(requested)
      parent = computed === requested ? "" : computed
    }

    return { entries, parent, home, truncated }
  } catch (error) {
    const code = (error as { code?: string }).code
    const message =
      code === "ENOENT"
        ? "Directory not found."
        : code === "EPERM" || code === "EACCES"
          ? "Access denied."
          : `Error: ${error instanceof Error ? error.message : String(error)}`
    return { ...base, error: message }
  }
}

const MAX_TEXT_BYTES_DEFAULT = 2 * 1024 * 1024
const MAX_TEXT_BYTES_LIMIT = 16 * 1024 * 1024
const MAX_READ_BYTES_DEFAULT = 256 * 1024
const MAX_READ_BYTES_LIMIT = 16 * 1024 * 1024

/** Readable error message from a node:fs error. */
function fsErrorMessage(error: unknown): string {
  const code = (error as { code?: string }).code
  if (code === "ENOENT") return "File not found."
  if (code === "EPERM" || code === "EACCES") return "Access denied."
  if (code === "EISDIR") return "The path is a directory."
  return `Error: ${error instanceof Error ? error.message : String(error)}`
}

function clampBytes(value: number | undefined, fallback: number, limit: number): number {
  const requested = value === undefined || !Number.isFinite(value) ? fallback : Math.trunc(value)
  return Math.min(Math.max(requested, 1), limit)
}

/** Whether a byte sample contains NUL (strong signal of a binary file). */
function containsNul(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 8192)
  for (let index = 0; index < limit; index += 1) {
    if (bytes[index] === 0) return true
  }
  return false
}

async function statFile(requested: string): Promise<FsStatResult> {
  const base: FsStatResult = { size: 0, mtimeMs: 0, isFile: false, isDirectory: false }
  try {
    const stats = await fs.stat(requested)
    return {
      ...base,
      size: stats.size,
      mtimeMs: stats.mtimeMs,
      isFile: stats.isFile(),
      isDirectory: stats.isDirectory(),
    }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }
}

/**
 * Reads a file as text: detects BOM and encoding (strict UTF-8 with
 * windows-1252 fallback), marks files with NUL as "binary" and cuts at
 * `maxBytes`. Never throws.
 */
async function readTextFile(requested: string, maxBytes?: number): Promise<FsReadTextResult> {
  const base: FsReadTextResult = { text: "", encoding: "binary", size: 0, truncated: false }
  const limit = clampBytes(maxBytes, MAX_TEXT_BYTES_DEFAULT, MAX_TEXT_BYTES_LIMIT)
  try {
    const stats = await fs.stat(requested)
    if (!stats.isFile()) return { ...base, size: stats.size, error: "The path is not a file." }
    const handle = await fs.open(requested, "r")
    try {
      const length = Math.min(stats.size, limit)
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, 0)
      const chunk = buffer.subarray(0, bytesRead)
      const truncated = stats.size > bytesRead

      if (containsNul(chunk)) return { ...base, size: stats.size, truncated }

      // UTF-8 BOM.
      if (chunk[0] === 0xef && chunk[1] === 0xbb && chunk[2] === 0xbf) {
        const text = new TextDecoder("utf-8", { fatal: false }).decode(chunk.subarray(3))
        return { text, encoding: "utf-8-bom", size: stats.size, truncated }
      }
      // UTF-16 BOMs.
      if (chunk[0] === 0xff && chunk[1] === 0xfe) {
        const text = new TextDecoder("utf-16le", { fatal: false }).decode(chunk.subarray(2))
        return { text, encoding: "utf-16le", size: stats.size, truncated }
      }
      if (chunk[0] === 0xfe && chunk[1] === 0xff) {
        const text = new TextDecoder("utf-16be", { fatal: false }).decode(chunk.subarray(2))
        return { text, encoding: "utf-16be", size: stats.size, truncated }
      }

      // Strict UTF-8; on failure (non UTF-8 file) fall back to windows-1252.
      // When cut, stream mode does not fail on a split multibyte character.
      try {
        const decoder = new TextDecoder("utf-8", { fatal: true })
        const text = decoder.decode(chunk, { stream: true })
        return { text, encoding: "utf-8", size: stats.size, truncated }
      } catch {
        const text = new TextDecoder("windows-1252").decode(chunk)
        return { text, encoding: "windows-1252", size: stats.size, truncated }
      }
    } finally {
      await handle.close()
    }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }
}

/** Reads a byte chunk of a file (base64), with offset and limit. Never throws. */
async function readBytesFile(requested: string, offset?: number, maxBytes?: number): Promise<FsReadBytesResult> {
  const base: FsReadBytesResult = { data: "", size: 0, start: 0, end: 0 }
  const limit = clampBytes(maxBytes, MAX_READ_BYTES_DEFAULT, MAX_READ_BYTES_LIMIT)
  try {
    const stats = await fs.stat(requested)
    if (!stats.isFile()) return { ...base, size: stats.size, error: "The path is not a file." }
    const start = Math.max(0, Math.trunc(offset ?? 0))
    if (start >= stats.size) return { ...base, size: stats.size, start, end: start }
    const handle = await fs.open(requested, "r")
    try {
      const length = Math.min(limit, stats.size - start)
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, start)
      const chunk = buffer.subarray(0, bytesRead)
      return { data: chunk.toString("base64"), size: stats.size, start, end: start + bytesRead }
    } finally {
      await handle.close()
    }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }
}

const MAX_DETAILS_PATHS = 2000
const DETAILS_CONCURRENCY = 16

/**
 * Stats a batch of paths with bounded concurrency (explorer detail columns).
 * Returns one entry per path, in completion order; never throws.
 */
async function detailsForPaths(requested: string[]): Promise<FsDetailsResult> {
  const paths = requested.slice(0, MAX_DETAILS_PATHS)
  const entries: FsDetailsEntry[] = []
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < paths.length) {
      const target = paths[next]
      next += 1
      const base: FsDetailsEntry = {
        path: target,
        size: 0,
        mtimeMs: 0,
        birthtimeMs: 0,
        readonly: false,
        isFile: false,
        isDirectory: false,
      }
      try {
        const stats = await fs.stat(target)
        entries.push({
          ...base,
          size: stats.size,
          mtimeMs: stats.mtimeMs,
          birthtimeMs: stats.birthtimeMs,
          readonly: (stats.mode & 0o222) === 0,
          isFile: stats.isFile(),
          isDirectory: stats.isDirectory(),
        })
      } catch (error) {
        entries.push({ ...base, error: fsErrorMessage(error) })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(DETAILS_CONCURRENCY, paths.length) }, () => worker()))
  return { entries }
}

/** Creates a directory. Never throws. */
async function makeDirectory(requested: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!requested) return { ok: false, error: "Empty path." }
    await fs.mkdir(requested)
    return { ok: true }
  } catch (error) {
    const code = (error as { code?: string }).code
    if (code === "EEXIST") return { ok: false, error: "The directory already exists." }
    return { ok: false, error: fsErrorMessage(error) }
  }
}

/** Renames a file or directory in place. Never throws. */
async function renameEntry(
  requested: string,
  newName: string,
): Promise<{ ok: boolean; newPath?: string; error?: string }> {
  try {
    if (!requested) return { ok: false, error: "Empty path." }
    if (!newName || newName === "." || newName === ".." || /[\\/:]/.test(newName)) {
      return { ok: false, error: "Invalid new name." }
    }
    const target = path.join(path.dirname(requested), newName)
    await fs.rename(requested, target)
    return { ok: true, newPath: target }
  } catch (error) {
    return { ok: false, error: fsErrorMessage(error) }
  }
}

/** Deletes files and directories (recursive). Never throws; per-item results. */
async function deleteEntries(requested: string[]): Promise<FsOpResult> {
  const results: FsOpItemResult[] = []
  for (const target of requested) {
    try {
      if (!target) throw new Error("Empty path.")
      await fs.rm(target, { recursive: true, force: true })
      results.push({ path: target, ok: true })
    } catch (error) {
      results.push({ path: target, ok: false, error: fsErrorMessage(error) })
    }
  }
  return { results }
}

/** Whether `destDir` is inside `source` (moving a directory into itself). */
function isInside(source: string, destDir: string): boolean {
  const resolvedSource = path.resolve(source)
  const resolvedDest = path.resolve(destDir)
  const relative = path.relative(resolvedSource, resolvedDest)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

/** Copies one source into `destDir`, honoring collisions. Never throws. */
async function copyOne(source: string, destDir: string, overwrite: boolean): Promise<FsOpItemResult> {
  try {
    if (!source) throw new Error("Empty path.")
    const dest = path.join(destDir, path.basename(source))
    if (dest === path.resolve(source)) throw new Error("The source and the destination are the same.")
    let exists = true
    try {
      await fs.stat(dest)
    } catch {
      exists = false
    }
    if (exists) {
      if (!overwrite) return { path: source, ok: false, error: "The destination already exists." }
      await fs.rm(dest, { recursive: true, force: true })
    }
    await fs.cp(source, dest, { recursive: true })
    return { path: source, ok: true }
  } catch (error) {
    return { path: source, ok: false, error: fsErrorMessage(error) }
  }
}

/** Moves one source into `destDir` (rename, or copy+delete across devices). */
async function moveOne(source: string, destDir: string, overwrite: boolean): Promise<FsOpItemResult> {
  try {
    if (!source) throw new Error("Empty path.")
    const dest = path.join(destDir, path.basename(source))
    if (dest === path.resolve(source)) return { path: source, ok: true }
    let exists = true
    try {
      await fs.stat(dest)
    } catch {
      exists = false
    }
    if (exists) {
      if (!overwrite) return { path: source, ok: false, error: "The destination already exists." }
      await fs.rm(dest, { recursive: true, force: true })
    }
    try {
      await fs.rename(source, dest)
    } catch (error) {
      if ((error as { code?: string }).code !== "EXDEV") throw error
      await fs.cp(source, dest, { recursive: true })
      await fs.rm(source, { recursive: true, force: true })
    }
    return { path: source, ok: true }
  } catch (error) {
    return { path: source, ok: false, error: fsErrorMessage(error) }
  }
}

/** Batch copy/move: validates the destination, then processes each source. */
async function batchTransfer(
  sources: string[],
  destDir: string,
  overwrite: boolean,
  move: boolean,
): Promise<FsOpResult> {
  try {
    if (!destDir) return { results: [], error: "Empty destination." }
    const destStat = await fs.stat(destDir)
    if (!destStat.isDirectory()) return { results: [], error: "The destination is not a directory." }
    for (const source of sources) {
      if (move) {
        let isDir = false
        try {
          isDir = (await fs.stat(source)).isDirectory()
        } catch {
          // Missing sources are reported per item below.
        }
        if (isDir && isInside(source, destDir)) {
          return { results: [], error: "A source directory cannot be moved into itself." }
        }
      }
    }
    const run = move ? moveOne : copyOne
    const results: FsOpItemResult[] = []
    for (const source of sources) {
      results.push(await run(source, destDir, overwrite))
    }
    return { results }
  } catch (error) {
    return { results: [], error: fsErrorMessage(error) }
  }
}

export default Plugin.define({
  id: "explorer",
  async setup(ctx) {
    // RPC registration: `fsList` powers the dual-pane file manager; `fsStat`,
    // `fsReadText` and `fsReadBytes` feed the plugin's file viewers; the
    // `openFile` event lets the agent open a project file in the viewer panel.
    const registration = await ctx.rpc.register(Explorer, {
      fsList: async (input) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return listDirectory(requested ?? "")
      },
      fsStat: async (input) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return statFile(requested ?? "")
      },
      fsReadText: async (input) => {
        const { path: requested, maxBytes } = (input ?? {}) as { path?: string; maxBytes?: number }
        return readTextFile(requested ?? "", maxBytes)
      },
      fsReadBytes: async (input) => {
        const { path: requested, offset, maxBytes } = (input ?? {}) as {
          path?: string
          offset?: number
          maxBytes?: number
        }
        return readBytesFile(requested ?? "", offset, maxBytes)
      },
      fsDetails: async (input) => {
        const { paths } = (input ?? {}) as { paths?: string[] }
        return detailsForPaths(Array.isArray(paths) ? paths : [])
      },
      fsMkdir: async (input) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return makeDirectory(requested ?? "")
      },
      fsRename: async (input) => {
        const { path: requested, newName } = (input ?? {}) as { path?: string; newName?: string }
        return renameEntry(requested ?? "", newName ?? "")
      },
      fsDelete: async (input) => {
        const { paths } = (input ?? {}) as { paths?: string[] }
        return deleteEntries(Array.isArray(paths) ? paths : [])
      },
      fsCopy: async (input) => {
        const { sources, destDir, overwrite } = (input ?? {}) as {
          sources?: string[]
          destDir?: string
          overwrite?: boolean
        }
        return batchTransfer(Array.isArray(sources) ? sources : [], destDir ?? "", overwrite === true, false)
      },
      fsMove: async (input) => {
        const { sources, destDir, overwrite } = (input ?? {}) as {
          sources?: string[]
          destDir?: string
          overwrite?: boolean
        }
        return batchTransfer(Array.isArray(sources) ? sources : [], destDir ?? "", overwrite === true, true)
      },
    })

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "project_tree",
        description:
          "Show a compact tree of the project directory (folders first, with a maximum depth). " +
          "Use it for a quick view of the project structure instead of repeated `ls` calls. " +
          "Omits node_modules, .git, dist and similar.",
        input: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Directory relative to the project root (defaults to the root).",
            },
            depth: {
              type: "number",
              description: "Maximum tree depth (default 3, max 8).",
            },
          },
          required: [],
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input, context) => {
          const { path: relativePath, depth } = (input ?? {}) as { path?: string; depth?: number }
          let root: string = ctx.location.directory
          try {
            const session = await ctx.session.get({ sessionID: context.sessionID })
            root = session.location.directory
          } catch {
            // The session may be gone; fall back to the plugin location.
          }

          const target = path.resolve(root, relativePath ?? "")
          if (relativeInside(root, target) === null && path.resolve(target) !== path.resolve(root)) {
            return { content: "Error: the path is outside the project." }
          }

          const maxDepth = Math.min(Math.max(Math.trunc(depth ?? MAX_TREE_DEPTH_DEFAULT), 1), MAX_TREE_DEPTH_LIMIT)
          const relativeTarget = relativeInside(root, target) ?? ""
          const tree = await buildTree(root, relativeTarget, maxDepth)
          const header = relativeTarget ? `${toSlashPath(relativeTarget)}/` : `${path.basename(root)}/`
          return { content: tree ? `${header}\n${tree}` : header }
        },
      })

      editor.add({
        name: "open_file",
        description:
          "Open a project file in the user's OpenCode Desktop side panel (code, images, PDF, Markdown…). " +
          "Use it when you want to show the user a specific file or when the user asks to open/see a file. " +
          "The path is relative to the project root. You can pass a line (1-based) to focus it. " +
          "It does not modify anything: it only asks the interface to open the file.",
        input: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Path of the file relative to the project root (backslashes also accepted).",
            },
            line: {
              type: "number",
              description: "Line (1-based) to focus in the file; optional.",
            },
          },
          required: ["path"],
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input, context) => {
          const { path: relativePath, line } = input as { path: string; line?: number }
          let root: string = ctx.location.directory
          try {
            const session = await ctx.session.get({ sessionID: context.sessionID })
            root = session.location.directory
          } catch {
            // The session may be gone; fall back to the plugin location.
          }

          const normalized = toSlashPath(relativePath).replace(/^\.\//, "")
          const absolute = path.resolve(root, normalized)
          if (relativeInside(root, absolute) === null) {
            return { content: "Error: the path is outside the project." }
          }

          try {
            const stat = await fs.stat(absolute)
            if (!stat.isFile()) return { content: `Error: ${normalized} is not a file.` }
          } catch {
            return { content: `Error: file ${normalized} not found.` }
          }

          const focusLine =
            typeof line === "number" && Number.isFinite(line) && line >= 1 ? Math.trunc(line) : undefined
          await registration.events.emit("openFile", {
            path: normalized,
            directory: root,
            sessionID: context.sessionID,
            ...(focusLine !== undefined ? { line: focusLine } : {}),
          })
          return {
            content: focusLine !== undefined
              ? `Asked to open ${normalized} (line ${focusLine}) in the user's desktop panel.`
              : `Asked to open ${normalized} in the user's desktop panel.`,
          }
        },
      })
    })

    return () => registration.dispose()
  },
})