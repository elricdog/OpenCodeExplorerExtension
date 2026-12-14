import { execFile } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const exec = promisify(execFile)

/** Repository root (the install dir): one level up from src/. */
export function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
}

export function isGitClone(): boolean {
  return existsSync(path.join(repoRoot(), ".git"))
}

async function git(args: string[], timeout = 20000): Promise<string> {
  const { stdout } = await exec("git", ["-C", repoRoot(), ...args], { timeout, windowsHide: true })
  return stdout
}

/** Number of commits the local clone is behind origin/main (0 when up to date). */
export async function behindCount(): Promise<number> {
  try {
    await git(["fetch", "--quiet", "origin", "main"])
    const out = await git(["rev-list", "HEAD..origin/main", "--count"])
    const n = Number.parseInt(out.trim(), 10)
    return Number.isFinite(n) ? n : 0
  } catch {
    return 0
  }
}

/** True when the working tree has no local modifications. */
export async function isClean(): Promise<boolean> {
  try {
    const out = await git(["status", "--porcelain"])
    return out.trim() === ""
  } catch {
    return false
  }
}

export interface UpdateResult {
  ok: boolean
  updated: boolean
  behind: number
  message?: string
}

/** Pull the latest main when the tree is clean; returns a readable result. */
export async function applyUpdate(): Promise<UpdateResult> {
  if (!isGitClone()) return { ok: false, updated: false, behind: 0, message: "not a git clone" }
  const behind = await behindCount()
  if (behind === 0) return { ok: true, updated: false, behind: 0 }
  if (!(await isClean())) return { ok: false, updated: false, behind, message: "local changes present" }
  try {
    await git(["pull", "--ff-only", "origin", "main"], 60000)
    return { ok: true, updated: true, behind }
  } catch (error) {
    return { ok: false, updated: false, behind, message: error instanceof Error ? error.message : String(error) }
  }
}

/** Semantic compare of "a" vs "b"; >0 when a is newer. */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map(Number)
  const pb = b.replace(/^v/, "").split(".").map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** Version declared in the local package.json. */
export function localVersion(): string {
  try {
    return JSON.parse(readFileSync(path.join(repoRoot(), "package.json"), "utf8")).version ?? "0.0.0"
  } catch {
    return "0.0.0"
  }
}