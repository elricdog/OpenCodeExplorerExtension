import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

/** Directories never descended into by the recursive walks. */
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

interface DirentLike {
  name: string
  isDirectory(): boolean
  isFile(): boolean
  isSymbolicLink(): boolean
}

/** Whether a byte sample contains NUL (binary signal). */
function containsNul(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 8192)
  for (let index = 0; index < limit; index += 1) if (bytes[index] === 0) return true
  return false
}

function fsErrorMessage(error: unknown): string {
  const code = (error as { code?: string }).code
  if (code === "ENOENT") return "File not found."
  if (code === "EPERM" || code === "EACCES") return "Access denied."
  return `Error: ${error instanceof Error ? error.message : String(error)}`
}

// --- Search & replace (replaceInFiles) ----------------------------------------

const REPLACE_FILE_LIMIT = 2000
const REPLACE_MAX_FILE_BYTES = 2 * 1024 * 1024
const REPLACE_PREVIEW_LINES = 5

export interface ReplaceFileResult {
  path: string
  relative: string
  /** Matches replaced (or that would be replaced in preview mode). */
  count: number
  /** First replaced lines, for the live preview. */
  preview: string[]
}

export interface ReplaceResult {
  results: ReplaceFileResult[]
  scanned: number
  truncated: boolean
  error?: string
}

/**
 * Replaces `query` with `replacement` in the text files of `directory`.
 * With `apply: false` it only previews; with `apply: true` it writes the
 * files (optionally keeping a `.bak` copy of each).
 */
export async function replaceInFilesImpl(input: {
  query?: string
  replacement?: string
  directory?: string
  isRegex?: boolean
  caseSensitive?: boolean
  apply?: boolean
  backup?: boolean
  maxResults?: number
}): Promise<ReplaceResult> {
  const base: ReplaceResult = { results: [], scanned: 0, truncated: false }
  const query = typeof input.query === "string" ? input.query : ""
  const directory = typeof input.directory === "string" ? input.directory : ""
  if (!query) return { ...base, error: "Empty query." }
  if (!directory) return { ...base, error: "No directory given." }
  try {
    const stats = await fs.stat(directory)
    if (!stats.isDirectory()) return { ...base, error: "Not a directory." }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }

  const caseSensitive = input.caseSensitive === true
  const isRegex = input.isRegex === true
  const replacement = input.replacement ?? ""
  let regex: RegExp
  try {
    const pattern = isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    regex = new RegExp(pattern, caseSensitive ? "g" : "gi")
  } catch {
    return { ...base, error: "Invalid regular expression." }
  }
  const apply = input.apply === true
  const backup = input.backup === true

  const files: Array<{ absolute: string; relative: string }> = []
  let truncated = false
  const queue: Array<{ dir: string; rel: string }> = [{ dir: directory, rel: "" }]
  while (queue.length > 0 && !truncated) {
    const { dir, rel } = queue.shift()!
    let dirents: DirentLike[]
    try {
      dirents = (await fs.readdir(dir, { withFileTypes: true })) as DirentLike[]
    } catch {
      continue
    }
    for (const dirent of dirents) {
      if (dirent.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(dirent.name)) continue
        queue.push({ dir: path.join(dir, dirent.name), rel: rel ? `${rel}/${dirent.name}` : dirent.name })
      } else if (dirent.isFile()) {
        files.push({ absolute: path.join(dir, dirent.name), relative: rel ? `${rel}/${dirent.name}` : dirent.name })
        if (files.length >= REPLACE_FILE_LIMIT) {
          truncated = true
          break
        }
      }
    }
  }

  const results: ReplaceFileResult[] = []
  let scanned = 0
  for (const task of files) {
    scanned += 1
    try {
      const stats = await fs.stat(task.absolute)
      if (!stats.isFile() || stats.size === 0 || stats.size > REPLACE_MAX_FILE_BYTES) continue
      const handle = await fs.open(task.absolute, "r")
      let text: string
      try {
        const buffer = Buffer.alloc(Math.min(stats.size, REPLACE_MAX_FILE_BYTES))
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
        const chunk = buffer.subarray(0, bytesRead)
        if (containsNul(chunk)) continue
        text = new TextDecoder("utf-8", { fatal: false }).decode(chunk)
      } finally {
        await handle.close()
      }
      const original = text
      const preview: string[] = []
      let count = 0
      const global = new RegExp(regex.source, regex.flags)
      text = text
        .split("\n")
        .map((line) =>
          line.replace(global, (match) => {
            count += 1
            if (preview.length < REPLACE_PREVIEW_LINES) preview.push(match)
            return replacement
          }),
        )
        .join("\n")
      if (count === 0) continue
      if (apply && text !== original) {
        if (backup) await fs.copyFile(task.absolute, `${task.absolute}.bak`)
        await fs.writeFile(task.absolute, text)
      }
      results.push({ path: task.absolute, relative: task.relative, count, preview })
    } catch {
      // Unreadable file: skip.
    }
  }

  return { results, scanned, truncated }
}

// --- Directory size (dirSize) --------------------------------------------------

const DIRSIZE_FILE_LIMIT = 20000

export interface DirSizeResult {
  size: number
  files: number
  truncated: boolean
  error?: string
}

/** Recursive size of a directory, with file and depth limits. Never throws. */
export async function dirSizeImpl(directory: string): Promise<DirSizeResult> {
  const base: DirSizeResult = { size: 0, files: 0, truncated: false }
  try {
    const stats = await fs.stat(directory)
    if (!stats.isDirectory()) return { ...base, size: stats.size, files: 1, error: "The path is not a directory." }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }
  let size = 0
  let files = 0
  let truncated = false
  const queue: Array<{ dir: string; depth: number }> = [{ dir: directory, depth: 0 }]
  while (queue.length > 0 && !truncated) {
    const { dir, depth } = queue.shift()!
    let dirents: DirentLike[]
    try {
      dirents = (await fs.readdir(dir, { withFileTypes: true })) as DirentLike[]
    } catch {
      continue
    }
    for (const dirent of dirents) {
      if (dirent.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(dirent.name)) continue
        if (depth < 12) queue.push({ dir: path.join(dir, dirent.name), depth: depth + 1 })
      } else if (dirent.isFile()) {
        files += 1
        if (files > DIRSIZE_FILE_LIMIT) {
          truncated = true
          break
        }
        try {
          const stat = await fs.stat(path.join(dir, dirent.name))
          size += stat.size
        } catch {
          // Unreadable file contributes nothing.
        }
      }
    }
  }
  return { size, files, truncated }
}

// --- Duplicate finder (findDuplicates) -----------------------------------------

const DUP_MAX_FILE_BYTES = 16 * 1024 * 1024
const DUP_FILE_LIMIT = 5000

export interface DuplicateGroup {
  hash: string
  size: number
  paths: string[]
}

export interface FindDuplicatesResult {
  groups: DuplicateGroup[]
  scanned: number
  truncated: boolean
  error?: string
}

/** Groups files of equal size and sha256 hash under `directory`. Never throws. */
export async function findDuplicatesImpl(directory: string): Promise<FindDuplicatesResult> {
  const base: FindDuplicatesResult = { groups: [], scanned: 0, truncated: false }
  try {
    const stats = await fs.stat(directory)
    if (!stats.isDirectory()) return { ...base, error: "Not a directory." }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }

  const files: string[] = []
  let truncated = false
  const queue: string[] = [directory]
  while (queue.length > 0 && !truncated) {
    const dir = queue.shift()!
    let dirents: DirentLike[]
    try {
      dirents = (await fs.readdir(dir, { withFileTypes: true })) as DirentLike[]
    } catch {
      continue
    }
    for (const dirent of dirents) {
      if (dirent.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(dirent.name)) continue
        queue.push(path.join(dir, dirent.name))
      } else if (dirent.isFile()) {
        files.push(path.join(dir, dirent.name))
        if (files.length >= DUP_FILE_LIMIT) {
          truncated = true
          break
        }
      }
    }
  }

  // Group by size first: hashing only same-size candidates saves time.
  const bySize = new Map<number, string[]>()
  for (const file of files) {
    try {
      const stat = await fs.stat(file)
      if (!stat.isFile() || stat.size === 0 || stat.size > DUP_MAX_FILE_BYTES) continue
      const list = bySize.get(stat.size) ?? []
      list.push(file)
      bySize.set(stat.size, list)
    } catch {
      // Unreadable file: skip.
    }
  }

  const groups: DuplicateGroup[] = []
  let scanned = 0
  for (const [size, list] of bySize) {
    if (list.length < 2) continue
    const byHash = new Map<string, string[]>()
    for (const file of list) {
      try {
        const buffer = await fs.readFile(file)
        scanned += 1
        const hash = createHash("sha256").update(buffer).digest("hex")
        const hashes = byHash.get(hash) ?? []
        hashes.push(file)
        byHash.set(hash, hashes)
      } catch {
        // Unreadable file: skip.
      }
    }
    for (const [hash, paths] of byHash) {
      if (paths.length >= 2) groups.push({ hash, size, paths })
    }
  }

  groups.sort((a, b) => b.size - a.size || b.paths.length - a.paths.length)
  return { groups, scanned, truncated }
}

// --- Archives (archiveList / archiveExtract) -----------------------------------

export interface ArchiveListResult {
  entries: string[]
  error?: string
}

/** Lists the members of a zip/tar archive with the system tar (bsdtar). */
export async function archiveListImpl(file: string): Promise<ArchiveListResult> {
  try {
    const { stdout } = await execFileAsync("tar", ["-tf", file], { timeout: 15_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
    const entries = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    return { entries }
  } catch (error) {
    return { entries: [], error: error instanceof Error ? error.message : String(error) }
  }
}

/** Extracts an archive into `destDir` with the system tar. */
export async function archiveExtractImpl(file: string, destDir: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await fs.mkdir(destDir, { recursive: true })
    await execFileAsync("tar", ["-xf", file, "-C", destDir], { timeout: 60_000, windowsHide: true })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

// --- Git stage / unstage (gitStage) --------------------------------------------

/** Stages (git add) or unstages (git reset) the given paths. */
export async function gitStageImpl(directory: string, paths: string[], stage: boolean): Promise<{ ok: boolean; error?: string }> {
  try {
    const args = stage ? ["add", "--", ...paths] : ["reset", "HEAD", "--", ...paths]
    await execFileAsync("git", ["-C", directory, ...args], { timeout: 15_000, windowsHide: true })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

// --- Recycle bin listing (recycleList) -----------------------------------------

export interface RecycleEntry {
  name: string
  size: number
  deletedOn: string
}

export interface RecycleListResult {
  entries: RecycleEntry[]
  error?: string
}

/** Lists the Windows recycle bin via Shell COM; XDG trash elsewhere. */
export async function recycleListImpl(): Promise<RecycleListResult> {
  try {
    if (process.platform === "win32") {
      const script =
        "$shell = New-Object -ComObject Shell.Application; $bin = $shell.Namespace(0xA); " +
        "$bin.Items() | ForEach-Object { \"$($_.Name)|$($_.Size)|$($_.ExtendedProperty('System.Recycle.DeletedOn'))\" }"
      const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
        timeout: 20_000,
        windowsHide: true,
      })
      const entries: RecycleEntry[] = []
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed) continue
        const [name, size, deletedOn] = trimmed.split("|")
        entries.push({ name: name ?? "", size: Number(size) || 0, deletedOn: deletedOn ?? "" })
      }
      return { entries }
    }
    const trash = path.join(os.homedir(), ".local", "share", "Trash", "files")
    const dirents = await fs.readdir(trash, { withFileTypes: true })
    return {
      entries: dirents.map((dirent) => ({ name: dirent.name, size: 0, deletedOn: "" })),
    }
  } catch (error) {
    return { entries: [], error: error instanceof Error ? error.message : String(error) }
  }
}

/** Restores one item from the Windows recycle bin by name. */
export async function recycleRestoreImpl(name: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (process.platform !== "win32") return { ok: false, error: "Restore is only supported on Windows." }
    const escaped = name.split("'").join("''")
    const script =
      `$shell = New-Object -ComObject Shell.Application; $bin = $shell.Namespace(0xA); ` +
      `$item = $bin.Items() | Where-Object { $_.Name -eq '${escaped}' } | Select-Object -First 1; ` +
      `if ($item) { $verb = $item.Verbs() | Where-Object { $_.Name -match 'Restore|Restaura' } | Select-Object -First 1; ` +
      `if ($verb) { $verb.DoIt() | Out-Null } else { throw 'no restore verb' } } else { throw 'not found' }`
    await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      timeout: 20_000,
      windowsHide: true,
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

// --- Tree listing (fsTree) ------------------------------------------------------

export interface FsTreeEntry {
  name: string
  path: string
  type: "file" | "directory"
  hidden: boolean
  /** Indentation level inside the tree (0 = the listed directory's children). */
  depth: number
  /** True when the entry is a symbolic link. */
  link?: boolean
}

export interface FsTreeResult {
  entries: FsTreeEntry[]
  error?: string
}

const TREE_MAX_ENTRIES = 2000

/** Flat breadth-first listing of a directory tree, with a depth per entry. */
export async function fsTreeImpl(directory: string, depth?: number): Promise<FsTreeResult> {
  const base: FsTreeResult = { entries: [] }
  const maxDepth = Math.min(Math.max(Math.trunc(depth ?? 2), 1), 4)
  try {
    const stats = await fs.stat(directory)
    if (!stats.isDirectory()) return { ...base, error: "Not a directory." }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }
  const entries: FsTreeEntry[] = []
  let truncated = false
  const queue: Array<{ dir: string; depth: number }> = [{ dir: directory, depth: 0 }]
  while (queue.length > 0 && !truncated) {
    const { dir, depth: level } = queue.shift()!
    let dirents: DirentLike[]
    try {
      dirents = (await fs.readdir(dir, { withFileTypes: true })) as DirentLike[]
    } catch {
      continue
    }
    dirents.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    })
    for (const dirent of dirents) {
      const isDir = dirent.isDirectory()
      if (isDir && IGNORED_DIRECTORIES.has(dirent.name)) continue
      entries.push({
        name: dirent.name,
        path: path.join(dir, dirent.name),
        type: isDir ? "directory" : "file",
        hidden: dirent.name.startsWith("."),
        depth: level,
        ...(dirent.isSymbolicLink() ? { link: true } : {}),
      })
      if (isDir && level + 1 < maxDepth) queue.push({ dir: path.join(dir, dirent.name), depth: level + 1 })
      if (entries.length >= TREE_MAX_ENTRIES) {
        truncated = true
        break
      }
    }
  }
  return { entries, ...(truncated ? { error: "truncated" } : {}) }
}