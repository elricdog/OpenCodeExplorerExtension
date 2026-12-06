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

export default Plugin.define({
  id: "personal-tools",
  async setup(ctx) {
    // RPC registration: the GUI listens to `openFile` and opens the file in its side panel;
    // `fsList` powers the general file-system explorer; `fsStat`/`fsReadText`/`fsReadBytes`
    // feed the plugin's own file viewers; `fsDetails` feeds the explorer's details rows.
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
