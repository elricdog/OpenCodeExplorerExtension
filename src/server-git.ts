import { execFile } from "node:child_process"
import path from "node:path"
import { promisify } from "node:util"
import type { GitChange, GitStatusResult } from "./rpc.js"
import { toSlashPath } from "./server-common.js"

const execFileAsync = promisify(execFile)

const GIT_STATUS_LIMIT = 2000

/** Maps a porcelain XY code to a change status. */
function gitStatusOf(x: string, y: string): GitChange["status"] | undefined {
  if (x === "?" && y === "?") return "untracked"
  if (x === "R" || y === "R") return "renamed"
  if (x === "A" || y === "A") return "added"
  if (x === "D" || y === "D") return "deleted"
  if (x === "M" || y === "M" || x === "T" || y === "T") return "modified"
  return undefined
}

/** Lists the working-tree changes of the repository containing `directory`. */
export async function gitStatusImpl(directory: string): Promise<GitStatusResult> {
  try {
    // Porcelain paths are relative to the repository root; resolve it once so
    // the GUI can match entries by absolute path.
    const { stdout: toplevel } = await execFileAsync("git", ["-C", directory, "rev-parse", "--show-toplevel"], {
      timeout: 10_000,
      windowsHide: true,
    })
    const root = toplevel.trim()
    const { stdout } = await execFileAsync(
      "git",
      ["-C", directory, "status", "--porcelain", "--untracked-files=all"],
      { timeout: 10_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
    )
    const changes: GitChange[] = []
    for (const line of stdout.split(/\r?\n/)) {
      if (line.length < 4) continue
      const x = line[0]
      const y = line[1]
      const status = gitStatusOf(x, y)
      if (!status) continue
      let file = line.slice(3)
      // Renames come as "old -> new"; keep the new path.
      const arrow = file.indexOf(" -> ")
      if (arrow >= 0) file = file.slice(arrow + 4)
      if (file.startsWith('"') && file.endsWith('"')) file = file.slice(1, -1)
      changes.push({ path: toSlashPath(path.join(root, file)), status })
      if (changes.length >= GIT_STATUS_LIMIT) break
    }
    return { changes }
  } catch {
    // Not a repository (or git missing): no markers, no error spam.
    return { changes: [] }
  }
}

/** Unified diff of one file against HEAD; untracked files diff against an empty file. */
export async function gitDiffImpl(file: string): Promise<{ diff: string; error?: string }> {
  const dir = path.dirname(file)
  const run = async (args: string[]): Promise<string> => {
    try {
      const { stdout } = await execFileAsync("git", ["-C", dir, ...args], {
        timeout: 15_000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      })
      return stdout
    } catch (error) {
      // `git diff --no-index` exits 1 when there is a diff; keep its stdout.
      const stdout = (error as { stdout?: string }).stdout
      if (typeof stdout === "string") return stdout
      throw error
    }
  }
  try {
    const tracked = await run(["diff", "HEAD", "--", file])
    if (tracked.trim()) return { diff: tracked }
    const untracked = await run(["diff", "--no-index", "--", "/dev/null", file])
    return { diff: untracked }
  } catch (error) {
    return { diff: "", error: error instanceof Error ? error.message : String(error) }
  }
}