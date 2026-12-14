import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"

const exec = promisify(execFile)

const ARCHIVE_EXT = new Set(["zip", "rar"])

/** True when the path points at (or inside) a zip/rar archive. */
export function isArchivePath(value: string): boolean {
  return ARCHIVE_EXT.has(path.extname(value).slice(1).toLowerCase()) || value.includes(".zip/") || value.includes(".rar/")
}

/** Splits "archive.zip/inner/dir" into { archive, inner }. */
export function splitArchive(value: string): { archive: string; inner: string } | undefined {
  const m = /^(.*\.(?:zip|rar))(?:[\\/](.*))?$/.exec(value)
  if (!m) return undefined
  return { archive: m[1], inner: m[2] ?? "" }
}

/** Password session cache (60 min) keyed by archive path. */
const sessions = new Map<string, { password: string; expires: number }>()
const SESSION_MS = 60 * 60 * 1000

export function rememberPassword(archive: string, password: string): void {
  sessions.set(archive, { password, expires: Date.now() + SESSION_MS })
}

export function knownPassword(archive: string): string | undefined {
  const hit = sessions.get(archive)
  if (!hit) return undefined
  if (Date.now() > hit.expires) {
    sessions.delete(archive)
    return undefined
  }
  return hit.password
}

async function which(tool: string): Promise<boolean> {
  try {
    await exec(process.platform === "win32" ? "where" : "which", [tool], { windowsHide: true })
    return true
  } catch {
    return false
  }
}

export interface ArchiveEntry {
  name: string
  path: string
  type: "file" | "directory"
}

/** Lists an archive (or a subfolder of it) using 7z/unrar; returns [] on failure. */
export async function listArchive(archive: string, inner: string, password?: string): Promise<ArchiveEntry[]> {
  if (!existsSync(archive)) return []
  const pw = password ?? knownPassword(archive)
  const args: string[] = ["l", "-slt"]
  if (pw) args.push(`-p${pw}`)
  args.push(archive)
  let out = ""
  const tool = (await which("7z")) ? "7z" : (await which("unrar")) ? "unrar" : null
  if (!tool) return []
  if (tool === "unrar") {
    // unrar lb lists bare names; build a flat file list.
    try {
      const r = await exec("unrar", pw ? ["lb", "-p"+pw, archive] : ["lb", archive], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
      out = r.stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((p) => `Path = ${p}\nFolder = -\n`)
        .join("")
    } catch {
      return []
    }
  } else {
    try {
      const r = await exec("7z", args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
      out = r.stdout
    } catch {
      return []
    }
  }
  const entries: ArchiveEntry[] = []
  const seen = new Set<string>()
  for (const block of out.split(/\r?\n\r?\n/)) {
    const pm = /^Path = (.+)$/m.exec(block)
    const fm = /^Folder = ([+-])$/m.exec(block)
    if (!pm) continue
    let rel = pm[1].replace(/[\\/]+$/, "")
    if (!rel) continue
    const isDir = fm ? fm[1] === "+" : false
    if (inner && !rel.toLowerCase().startsWith(inner.toLowerCase().replace(/[\\/]+$/, ""))) continue
    const name = rel.split(/[\\/]/).pop() ?? rel
    if (seen.has(rel)) continue
    seen.add(rel)
    entries.push({ name, path: rel, type: isDir ? "directory" : "file" })
  }
  return entries
}

/** Adds a real file into a zip archive (7z a). */
export async function archiveAdd(archive: string, source: string): Promise<{ ok: boolean; message?: string }> {
  if (!(await which("7z"))) return { ok: false, message: "7z not available" }
  try {
    await exec("7z", ["a", archive, source], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** Removes an entry from a zip archive (7z d). */
export async function archiveRemove(archive: string, inner: string): Promise<{ ok: boolean; message?: string }> {
  if (!(await which("7z"))) return { ok: false, message: "7z not available" }
  try {
    await exec("7z", ["d", archive, inner], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** Reads a file inside an archive to stdout (text). */
export async function readArchiveText(archive: string, inner: string, password?: string): Promise<string> {
  const pw = password ?? knownPassword(archive)
  const tool = (await which("7z")) ? "7z" : (await which("unrar")) ? "unrar" : null
  if (!tool) throw new Error("no archive tool")
  const cmd = tool === "7z" ? "7z" : "unrar"
  const args = tool === "7z" ? ["x", "-so", ...(pw ? [`-p${pw}`] : []), archive, inner] : ["p", "-in", ...(pw ? [`-p${pw}`] : []), archive, inner]
  const r = await exec(cmd, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  return r.stdout
}