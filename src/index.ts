import { Plugin } from "@opencode/plugin"
import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import {
  PersonalTools,
  type FsDetailsEntry,
  type FsDetailsResult,
  type FsEntry,
  type FsListResult,
  type FsReadBytesResult,
  type FsReadTextResult,
  type FsStatResult,
  type GitCommit,
  type GitDiffResult,
  type GitFileHistoryResult,
  type SearchInFilesResult,
  type SearchMatch,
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

const MAX_ENTRIES_PER_DIRECTORY = 50
const MAX_DEPTH_DEFAULT = 3
const MAX_DEPTH_LIMIT = 8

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
 * lists at most `MAX_ENTRIES_PER_DIRECTORY` entries.
 */
async function buildTree(root: string, relDir: string, maxDepth: number, depth = 0, prefix = ""): Promise<string> {
  const absolute = path.resolve(root, relDir)
  let entries: DirentLike[]
  try {
    entries = (await fs.readdir(absolute, { withFileTypes: true })) as DirentLike[]
  } catch {
    return `${prefix}(no es pot llegir ${relDir || "."})`
  }

  const directories = entries.filter((entry) => entry.isDirectory() && !IGNORED_DIRECTORIES.has(entry.name)).sort(compareByName)
  const files = entries.filter((entry) => entry.isFile()).sort(compareByName)
  const shown = [...directories, ...files]
  const limited = shown.slice(0, MAX_ENTRIES_PER_DIRECTORY)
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
    lines.push(`${prefix}… (+${shown.length - limited.length} més)`)
  }

  return lines.join("\n")
}

/** Normalizes a Windows or POSIX relative path to slash-separated form. */
function toSlashPath(value: string): string {
  return value.split("\\").join("/")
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
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "[System.IO.DriveInfo]::GetDrives() | ForEach-Object { $_.Name }",
      ],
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
        type: "directory",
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
          return { name: `${letter}:`, path: root, type: "directory", hidden: false }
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
 * Llista unitats (Windows) o l'arrel, o les entrades d'un directori absolut.
 * Mai no llança: els problemes es retornen com a `error` legible.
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
    if (!stat.isDirectory()) return { ...base, error: "No és un directori." }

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
        ? "Directori no trobat."
        : code === "EPERM" || code === "EACCES"
          ? "Accés denegat."
          : `Error: ${error instanceof Error ? error.message : String(error)}`
    return { ...base, error: message }
  }
}

/** Returns the workspace-relative path of `target` inside `root`, or null when outside. */
function relativeInside(root: string, target: string): string | null {
  const resolvedRoot = path.resolve(root)
  const resolvedTarget = path.resolve(target)
  const relative = path.relative(resolvedRoot, resolvedTarget)
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null
  return toSlashPath(relative)
}

const MAX_TEXT_BYTES_DEFAULT = 2 * 1024 * 1024
const MAX_TEXT_BYTES_LIMIT = 16 * 1024 * 1024
const MAX_READ_BYTES_DEFAULT = 256 * 1024
const MAX_READ_BYTES_LIMIT = 16 * 1024 * 1024

/** Missatge d'error legible a partir d'un error de node:fs. */
function fsErrorMessage(error: unknown): string {
  const code = (error as { code?: string }).code
  if (code === "ENOENT") return "No s'ha trobat el fitxer."
  if (code === "EPERM" || code === "EACCES") return "Accés denegat."
  if (code === "EISDIR") return "La ruta és un directori."
  return `Error: ${error instanceof Error ? error.message : String(error)}`
}

function clampBytes(value: number | undefined, fallback: number, limit: number): number {
  const requested = value === undefined || !Number.isFinite(value) ? fallback : Math.trunc(value)
  return Math.min(Math.max(requested, 1), limit)
}

/** Indica si una mostra de bytes conté NUL (senyal fort de fitxer binari). */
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

const MAX_DETAILS_PATHS = 2000
const DETAILS_CONCURRENCY = 16

/**
 * Estatitza un lot de camins amb concurrència limitada (vista de detalls de
 * l'explorador). Retorna una entrada per camí, en ordre de finalització;
 * mai no llança.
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

/**
 * Llegeix un fitxer com a text: detecta BOM i codificació (UTF-8 estricte amb
 * reserva windows-1252), marca els fitxers amb NUL com a "binary" i talla per
 * `maxBytes`. Mai no llança.
 */
async function readTextFile(requested: string, maxBytes?: number): Promise<FsReadTextResult> {
  const base: FsReadTextResult = { text: "", encoding: "binary", size: 0, truncated: false }
  const limit = clampBytes(maxBytes, MAX_TEXT_BYTES_DEFAULT, MAX_TEXT_BYTES_LIMIT)
  try {
    const stats = await fs.stat(requested)
    if (!stats.isFile()) return { ...base, size: stats.size, error: "La ruta no és un fitxer." }
    const handle = await fs.open(requested, "r")
    try {
      const length = Math.min(stats.size, limit)
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, 0)
      const chunk = buffer.subarray(0, bytesRead)
      const truncated = stats.size > bytesRead

      if (containsNul(chunk)) return { ...base, size: stats.size, truncated }

      // BOM UTF-8.
      if (chunk[0] === 0xef && chunk[1] === 0xbb && chunk[2] === 0xbf) {
        const text = new TextDecoder("utf-8", { fatal: false }).decode(chunk.subarray(3))
        return { text, encoding: "utf-8-bom", size: stats.size, truncated }
      }
      // BOM UTF-16.
      if (chunk[0] === 0xff && chunk[1] === 0xfe) {
        const text = new TextDecoder("utf-16le", { fatal: false }).decode(chunk.subarray(2))
        return { text, encoding: "utf-16le", size: stats.size, truncated }
      }
      if (chunk[0] === 0xfe && chunk[1] === 0xff) {
        const text = new TextDecoder("utf-16be", { fatal: false }).decode(chunk.subarray(2))
        return { text, encoding: "utf-16be", size: stats.size, truncated }
      }

      // UTF-8 estricte; si falla (fitxer no UTF-8), reserva windows-1252.
      // En cas de tall, el mode stream no falla per un caràcter multibyte partit.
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

/** Llegeix un tram de bytes d'un fitxer (base64), amb desplaçament i límit. Mai no llança. */
async function readBytesFile(requested: string, offset?: number, maxBytes?: number): Promise<FsReadBytesResult> {
  const base: FsReadBytesResult = { data: "", size: 0, start: 0, end: 0, truncated: false }
  const limit = clampBytes(maxBytes, MAX_READ_BYTES_DEFAULT, MAX_READ_BYTES_LIMIT)
  const start = offset === undefined || !Number.isFinite(offset) ? 0 : Math.max(0, Math.trunc(offset))
  try {
    const stats = await fs.stat(requested)
    if (!stats.isFile()) return { ...base, size: stats.size, start, end: start, error: "La ruta no és un fitxer." }
    if (start >= stats.size) return { ...base, size: stats.size, start, end: stats.size }
    const length = Math.min(limit, stats.size - start)
    const handle = await fs.open(requested, "r")
    try {
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, start)
      const chunk = buffer.subarray(0, bytesRead)
      const end = start + bytesRead
      return {
        data: chunk.toString("base64"),
        size: stats.size,
        start,
        end,
        truncated: end < stats.size,
      }
    } finally {
      await handle.close()
    }
  } catch (error) {
    return { ...base, start, error: fsErrorMessage(error) }
  }
}

// --- Cerca de contingut (searchInFiles) -------------------------------------

const SEARCH_RESULT_LIMIT = 500
const SEARCH_FILE_LIMIT = 5000
const SEARCH_MAX_FILE_BYTES = 2 * 1024 * 1024
const SEARCH_CONCURRENCY = 8
const SEARCH_MATCHES_PER_LINE = 20
const SEARCH_MATCHES_PER_FILE = 200
const SEARCH_PREVIEW_CHARS = 300

interface SearchFileTask {
  absolute: string
  relative: string
}

/**
 * Cerca `query` dins dels fitxers de text de `directory` (recorregut depth-first
 * omissant IGNORED_DIRECTORIES). Els binaris (NUL) i els fitxers grans es salten.
 * Mai no llança: els problemes es retornen com a `error` legible.
 */
async function searchInFilesImpl(input: {
  query?: string
  directory?: string
  isRegex?: boolean
  caseSensitive?: boolean
  maxResults?: number
}): Promise<SearchInFilesResult> {
  const base: SearchInFilesResult = { results: [], scanned: 0, truncated: false }
  const query = typeof input.query === "string" ? input.query : ""
  const directory = typeof input.directory === "string" ? input.directory : ""
  if (!query.trim()) return { ...base, error: "Consulta buida." }
  if (!directory) return { ...base, error: "Directori no indicat." }

  try {
    const stats = await fs.stat(directory)
    if (!stats.isDirectory()) return { ...base, error: "No és un directori." }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }

  const caseSensitive = input.caseSensitive === true
  const isRegex = input.isRegex === true
  let regex: RegExp | undefined
  if (isRegex) {
    try {
      regex = new RegExp(query, caseSensitive ? "" : "i")
    } catch {
      return { ...base, error: "Expressió regular no vàlida." }
    }
  }
  const needle = caseSensitive ? query : query.toLowerCase()
  const limit =
    input.maxResults === undefined || !Number.isFinite(input.maxResults)
      ? SEARCH_RESULT_LIMIT
      : Math.min(Math.max(Math.trunc(input.maxResults), 1), SEARCH_RESULT_LIMIT)

  // Recull els fitxers candidats (recorregut iteratiu, amb límit).
  const files: SearchFileTask[] = []
  let walkTruncated = false
  const queue: Array<{ dir: string; rel: string }> = [{ dir: directory, rel: "" }]
  while (queue.length > 0 && !walkTruncated) {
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
        if (files.length >= SEARCH_FILE_LIMIT) {
          walkTruncated = true
          break
        }
      }
    }
  }

  // Explora els fitxers amb concurrència limitada i atura-nos quan cal.
  const results: SearchMatch[] = []
  let scanned = 0
  let stop = false
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < files.length && !stop) {
      const task = files[next]
      next += 1
      scanned += 1
      try {
        const stats = await fs.stat(task.absolute)
        if (!stats.isFile() || stats.size === 0 || stats.size > SEARCH_MAX_FILE_BYTES) continue
        const handle = await fs.open(task.absolute, "r")
        let text: string
        try {
          const buffer = Buffer.alloc(Math.min(stats.size, SEARCH_MAX_FILE_BYTES))
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
          const chunk = buffer.subarray(0, bytesRead)
          if (containsNul(chunk)) continue
          text = new TextDecoder("utf-8", { fatal: false }).decode(chunk)
          // El BOM inicial desplaçaria les columnes de la primera línia.
          if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
        } finally {
          await handle.close()
        }
        const lines = text.split("\n")
        let fileMatches = 0
        for (let index = 0; index < lines.length && fileMatches < SEARCH_MATCHES_PER_FILE; index += 1) {
          const raw = lines[index]
          const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw
          const haystack = caseSensitive ? line : line.toLowerCase()
          const spans: Array<{ start: number; end: number }> = []
          if (regex) {
            const global = new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : `${regex.flags}g`)
            let match: RegExpExecArray | null
            while ((match = global.exec(line)) !== null && spans.length < SEARCH_MATCHES_PER_LINE) {
              if (match[0].length === 0) {
                global.lastIndex += 1
                continue
              }
              spans.push({ start: match.index, end: match.index + match[0].length })
            }
          } else {
            let cursor = haystack.indexOf(needle)
            while (cursor >= 0 && spans.length < SEARCH_MATCHES_PER_LINE) {
              spans.push({ start: cursor, end: cursor + needle.length })
              cursor = haystack.indexOf(needle, cursor + needle.length)
            }
          }
          for (const span of spans) {
            if (results.length >= limit) {
              stop = true
              break
            }
            const preview = line.length > SEARCH_PREVIEW_CHARS ? line.slice(0, SEARCH_PREVIEW_CHARS) : line
            results.push({
              path: task.absolute,
              relative: task.relative,
              line: index + 1,
              column: span.start + 1,
              text: preview,
              matchStart: Math.min(span.start, preview.length),
              matchEnd: Math.min(span.end, preview.length),
            })
            fileMatches += 1
          }
          if (stop) break
        }
      } catch {
        // Fitxer il·legit: continua amb el següent.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(SEARCH_CONCURRENCY, files.length) }, () => worker()))

  results.sort((a, b) => {
    const byPath = a.relative.localeCompare(b.relative, undefined, { sensitivity: "base" })
    return byPath !== 0 ? byPath : a.line - b.line || a.column - b.column
  })

  return {
    results,
    scanned,
    truncated: walkTruncated || stop || next < files.length,
  }
}

// --- Integració amb git (gitDiff, gitFileHistory) ----------------------------

const GIT_TIMEOUT_MS = 15_000
const GIT_MAX_BUFFER = 16 * 1024 * 1024
const GIT_DIFF_MAX_BYTES = 2 * 1024 * 1024
const GIT_DIFF_MAX_LINES = 4000
const COMMIT_HASH_RE = /^[0-9a-fA-F]{4,40}$/
const HISTORY_MAX_COUNT = 100
const HISTORY_DEFAULT_COUNT = 50

interface GitRunResult {
  stdout: string
  code: number
}

/** Executa git amb argument vector (sense shell). Mai no llança per codi de sortida. */
async function runGit(args: string[], cwd: string): Promise<GitRunResult> {
  try {
    const result = await execFileAsync("git", args, {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: GIT_MAX_BUFFER,
      windowsHide: true,
    })
    return { stdout: result.stdout, code: 0 }
  } catch (error) {
    const failure = error as { code?: unknown; stdout?: unknown }
    // Codi de sortida no zero amb stdout disponible: git ha funcionat (p. ex. diff amb canvis → 1).
    if (typeof failure.code === "number" && typeof failure.stdout === "string") {
      return { stdout: failure.stdout, code: failure.code }
    }
    throw error
  }
}

/** Arrel del repositori git que conté `filePath`, o null si no n'hi ha. */
async function findRepoRoot(filePath: string): Promise<string | null> {
  try {
    const { stdout, code } = await runGit(["rev-parse", "--show-toplevel"], path.dirname(filePath))
    if (code !== 0) return null
    return stdout.trim() || null
  } catch {
    return null
  }
}

/** Construeix un diff d'addició pura per a un fitxer no seguit per git. */
async function syntheticAdditionDiff(relative: string, absolute: string): Promise<{ diff: string; truncated: boolean }> {
  const header = [
    `diff --git a/${relative} b/${relative}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${relative}`,
  ]
  const stats = await fs.stat(absolute)
  const handle = await fs.open(absolute, "r")
  try {
    const buffer = Buffer.alloc(Math.min(stats.size, GIT_DIFF_MAX_BYTES))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    const chunk = buffer.subarray(0, bytesRead)
    if (containsNul(chunk)) return { diff: "", truncated: false }
    let text = new TextDecoder("utf-8", { fatal: false }).decode(chunk)
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    const all = text.split("\n")
    if (all.length > 0 && all[all.length - 1] === "") all.pop()
    const shown = all.slice(0, GIT_DIFF_MAX_LINES)
    const body = [
      `@@ -0,0 +1,${shown.length} @@`,
      ...shown.map((line) => `+${line.endsWith("\r") ? line.slice(0, -1) : line}`),
    ]
    return { diff: [...header, ...body].join("\n"), truncated: all.length > shown.length }
  } finally {
    await handle.close()
  }
}

/** Diff unificat d'un fitxer contra `base` (per defecte HEAD); fitxers no seguit → addició pura. */
async function gitDiffForFile(requested: string, base?: string, maxBytes?: number, otherPath?: string): Promise<GitDiffResult> {
  const baseResult: GitDiffResult = { diff: "", untracked: false, truncated: false }
  try {
    const stats = await fs.stat(requested)
    if (!stats.isFile()) return { ...baseResult, error: "La ruta no és un fitxer." }

    // Comparació directa de dos fitxers (sense repositori): git diff --no-index.
    if (otherPath) {
      const otherStats = await fs.stat(otherPath)
      if (!otherStats.isFile()) return { ...baseResult, error: "L'altra ruta no és un fitxer." }
      const { stdout, code } = await runGit(
        ["diff", "--no-index", "--no-color", "--unified=3", "--", requested, otherPath],
        path.dirname(requested),
      )
      if (code > 1) return { ...baseResult, error: "git diff ha fallat." }
      const limit = clampBytes(maxBytes, GIT_DIFF_MAX_BYTES, GIT_DIFF_MAX_BYTES)
      let diff = stdout
      let truncated = false
      if (diff.length > limit) {
        diff = diff.slice(0, limit)
        truncated = true
      }
      return { diff, untracked: false, truncated }
    }

    const root = await findRepoRoot(requested)
    if (!root) return { ...baseResult, error: "El fitxer no és dins d'un repositori git." }
    const relative = toSlashPath(path.relative(root, requested))
    const revision = base && COMMIT_HASH_RE.test(base) ? base : "HEAD"
    const { stdout, code } = await runGit(["diff", "--no-color", "--unified=3", revision, "--", relative], root)
    if (code > 1) return { ...baseResult, error: "git diff ha fallat." }
    let diff = stdout
    let untracked = false
    let lineTruncated = false
    if (!diff.trim() && revision === "HEAD") {
      const status = await runGit(["status", "--porcelain", "--", relative], root)
      const isUntracked = status.code === 0 && status.stdout.split("\n").some((line) => line.startsWith("??"))
      if (isUntracked) {
        untracked = true
        const synthetic = await syntheticAdditionDiff(relative, requested)
        diff = synthetic.diff
        lineTruncated = synthetic.truncated
      }
    }
    const limit = clampBytes(maxBytes, GIT_DIFF_MAX_BYTES, GIT_DIFF_MAX_BYTES)
    let truncated = lineTruncated
    if (diff.length > limit) {
      diff = diff.slice(0, limit)
      truncated = true
    }
    return { diff, untracked, truncated }
  } catch (error) {
    return { ...baseResult, error: fsErrorMessage(error) }
  }
}

/** Historial de commits d'un fitxer (`git log --follow`). */
async function gitFileHistoryForFile(requested: string, maxCount?: number): Promise<GitFileHistoryResult> {
  const base: GitFileHistoryResult = { commits: [] }
  try {
    const stats = await fs.stat(requested)
    if (!stats.isFile()) return { ...base, error: "La ruta no és un fitxer." }
    const root = await findRepoRoot(requested)
    if (!root) return { ...base, error: "El fitxer no és dins d'un repositori git." }
    const relative = toSlashPath(path.relative(root, requested))
    const requestedCount =
      maxCount === undefined || !Number.isFinite(maxCount) ? HISTORY_DEFAULT_COUNT : Math.trunc(maxCount)
    const count = Math.min(Math.max(requestedCount, 1), HISTORY_MAX_COUNT)
    const { stdout, code } = await runGit(
      ["log", "--follow", "--no-color", `--max-count=${count}`, "--format=%H%x1f%aI%x1f%an%x1f%s", "--", relative],
      root,
    )
    if (code !== 0) return { ...base, error: "git log ha fallat." }
    const commits: GitCommit[] = []
    for (const line of stdout.split("\n")) {
      if (!line.trim()) continue
      const parts = line.split("\x1f")
      const [hash, date, author] = parts
      if (!hash) continue
      commits.push({ hash, date: date ?? "", author: author ?? "", subject: parts.slice(3).join("\x1f") })
    }
    return { ...base, commits }
  } catch (error) {
    return { ...base, error: fsErrorMessage(error) }
  }
}

export default Plugin.define({
  id: "personal-tools",
  async setup(ctx) {
    // RPC registration: the GUI listens to `openFile` and opens the file in its side panel;
    // `fsList` powers the general file-system explorer; `fsStat`/`fsReadText`/`fsReadBytes`
    // feed the plugin's own file viewers; `fsDetails` feeds the explorer's details rows;
    // `searchInFiles` powers the content search panel; `gitDiff`/`gitFileHistory` feed the
    // viewer's diff and history views.
    const registration = await ctx.rpc.register(PersonalTools, {
      fsList: async (input) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return listDirectory(requested ?? "")
      },
      fsStat: async (input) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return statFile(requested ?? "")
      },
      fsDetails: async (input) => {
        const { paths } = (input ?? {}) as { paths?: string[] }
        return detailsForPaths(Array.isArray(paths) ? paths : [])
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
      searchInFiles: async (input) => {
        const { query, directory, isRegex, caseSensitive, maxResults } = (input ?? {}) as {
          query?: string
          directory?: string
          isRegex?: boolean
          caseSensitive?: boolean
          maxResults?: number
        }
        return searchInFilesImpl({ query, directory, isRegex, caseSensitive, maxResults })
      },
      gitDiff: async (input) => {
        const { path: requested, base, otherPath, maxBytes } = (input ?? {}) as {
          path?: string
          base?: string
          otherPath?: string
          maxBytes?: number
        }
        return gitDiffForFile(requested ?? "", base, maxBytes, otherPath)
      },
      gitFileHistory: async (input) => {
        const { path: requested, maxCount } = (input ?? {}) as { path?: string; maxCount?: number }
        return gitFileHistoryForFile(requested ?? "", maxCount)
      },
    })

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "project_tree",
        description:
          "Mostra un arbre compacte del directori del projecte (carpetes primer, amb profunditat màxima). " +
          "Fes-lo servir per tenir una visió ràpida de l'estructura del projecte en lloc de fer `ls` repetits. " +
          "Omet node_modules, .git, dist i similars.",
        input: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Directori relatiu a l'arrel del projecte (per defecte, l'arrel).",
            },
            depth: {
              type: "number",
              description: "Profunditat màxima de l'arbre (per defecte 3, màxim 8).",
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
            return { content: "Error: la ruta és fora del projecte." }
          }

          const maxDepth = Math.min(Math.max(Math.trunc(depth ?? MAX_DEPTH_DEFAULT), 1), MAX_DEPTH_LIMIT)
          const relativeTarget = relativeInside(root, target) ?? ""
          const tree = await buildTree(root, relativeTarget, maxDepth)
          const header = relativeTarget ? `${toSlashPath(relativeTarget)}/` : `${path.basename(root)}/`
          return { content: tree ? `${header}\n${tree}` : header }
        },
      })

      editor.add({
        name: "open_file",
        description:
          "Obre un fitxer del projecte al panell lateral d'OpenCode Desktop de l'usuari (codi, imatges, PDF, Markdown...). " +
          "Fes-la servir quan vulguis mostrar-li un fitxer concret o quan l'usuari demani obrir/veure un fitxer. " +
          "La ruta és relativa a l'arrel del projecte. Pots passar una línia (base 1) per focusar-s'hi. " +
          "No modifica res: només demana obrir el fitxer a la interfície.",
        input: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Ruta del fitxer relativa a l'arrel del projecte (també s'accepten barres invertides).",
            },
            line: {
              type: "number",
              description: "Línia (base 1) on focusar el fitxer; opcional.",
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
            return { content: "Error: la ruta és fora del projecte." }
          }

          try {
            const stat = await fs.stat(absolute)
            if (!stat.isFile()) return { content: `Error: ${normalized} no és un fitxer.` }
          } catch {
            return { content: `Error: no s'ha trobat el fitxer ${normalized}.` }
          }

          const focusLine = typeof line === "number" && Number.isFinite(line) && line >= 1 ? Math.trunc(line) : undefined
          await registration.events.emit("openFile", {
            path: normalized,
            directory: root,
            sessionID: context.sessionID,
            ...(focusLine !== undefined ? { line: focusLine } : {}),
          })
          return {
            content: focusLine !== undefined
              ? `Demanat obrir ${normalized} (línia ${focusLine}) al panell de l'escriptori de l'usuari.`
              : `Demanat obrir ${normalized} al panell de l'escriptori de l'usuari.`,
          }
        },
      })
    })

    return () => registration.dispose()
  },
})
