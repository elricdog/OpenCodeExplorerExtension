import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import type {
  FsDetailsEntry,
  FsDetailsResult,
  FsEntry,
  FsListResult,
  FsOpItemResult,
  FsOpResult,
  FsReadBytesResult,
  FsReadTextResult,
  FsStatResult,
} from "./rpc.js"
import { listArchive, readArchiveText, splitArchive } from "./archive.js"
import { clampBytes, containsNul, fsErrorMessage } from "./server-common.js"

const execFileAsync = promisify(execFile)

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
export async function listDirectory(requested: string): Promise<FsListResult> {
  const home = os.homedir()
  const isWindows = process.platform === "win32"
  const base: FsListResult = { entries: [], parent: "", home, truncated: false }

  try {
    if (!requested) {
      const entries = await listDrives()
      return { ...base, entries }
    }

    // Virtual browsing inside a zip/rar archive.
    const arch = splitArchive(requested)
    if (arch) {
      const list = await listArchive(arch.archive, arch.inner)
      if (list.length === 0) return { ...base, error: "Archive is empty, unreadable or password required." }
      const entries: FsEntry[] = list.map((entry) => ({
        name: entry.name,
        path: `${arch.archive}/${entry.path}`,
        type: entry.type,
        hidden: false,
      }))
      entries.sort(compareEntries)
      const parent =
        arch.inner === ""
          ? path.dirname(arch.archive)
          : `${arch.archive}/${arch.inner.split(/[\\/]/).slice(0, -1).join("/")}`.replace(/[\\/]+$/, "")
      return { ...base, entries, parent, home, truncated: false }
    }

    // A bare drive letter ("C:") means the drive's CWD on Windows, not the root;
    // normalise it to "C:\" so listing the root always works.
    let target = requested
    if (isWindows && /^[A-Za-z]:$/.test(target)) target = `${target}\\`

    const stat = await fs.stat(target)
    if (!stat.isDirectory()) return { ...base, error: "Not a directory." }

    const dirents = await fs.readdir(target, { withFileTypes: true })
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
          type = (await fs.stat(path.join(target, dirent.name))).isDirectory() ? "directory" : "file"
        } catch {
          type = "file"
        }
      }
      entries.push({
        name: dirent.name,
        path: path.join(target, dirent.name),
        type,
        hidden: dirent.name.startsWith("."),
        ...(dirent.isSymbolicLink() ? { link: true } : {}),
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
    return { ...base, error: fsErrorMessage(error) }
  }
}

const MAX_TEXT_BYTES_DEFAULT = 2 * 1024 * 1024
const MAX_TEXT_BYTES_LIMIT = 16 * 1024 * 1024
const MAX_READ_BYTES_DEFAULT = 256 * 1024
const MAX_READ_BYTES_LIMIT = 16 * 1024 * 1024

export async function statFile(requested: string): Promise<FsStatResult> {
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
export async function readTextFile(requested: string, maxBytes?: number): Promise<FsReadTextResult> {
  const base: FsReadTextResult = { text: "", encoding: "binary", size: 0, truncated: false }
  const limit = clampBytes(maxBytes, MAX_TEXT_BYTES_DEFAULT, MAX_TEXT_BYTES_LIMIT)
  try {
    const arch = splitArchive(requested)
    if (arch && arch.inner) {
      const text = await readArchiveText(arch.archive, arch.inner)
      const chunk = text.slice(0, limit)
      return { ...base, text: chunk, encoding: "utf-8", size: text.length, truncated: text.length > chunk.length }
    }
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
        const text = new TextDecoder("utf-16le", { fatal: false }).decode(chunk)
        return { text, encoding: "utf-16le", size: stats.size, truncated }
      }
      if (chunk[0] === 0xfe && chunk[1] === 0xff) {
        const text = new TextDecoder("utf-16be", { fatal: false }).decode(chunk)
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
export async function readBytesFile(requested: string, offset?: number, maxBytes?: number): Promise<FsReadBytesResult> {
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
export async function detailsForPaths(requested: string[]): Promise<FsDetailsResult> {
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
export async function makeDirectory(requested: string): Promise<{ ok: boolean; error?: string }> {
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
export async function renameEntry(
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
export async function deleteEntries(requested: string[]): Promise<FsOpResult> {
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
export async function batchTransfer(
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