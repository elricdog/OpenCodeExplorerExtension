import { promises as fs } from "node:fs"
import path from "node:path"
import { toSlashPath } from "./server-common.js"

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
export const MAX_TREE_DEPTH_DEFAULT = 3
export const MAX_TREE_DEPTH_LIMIT = 8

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
export async function buildTree(root: string, relDir: string, maxDepth: number, depth = 0, prefix = ""): Promise<string> {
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

/** Returns the workspace-relative path of `target` inside `root`, or null when outside. */
export function relativeInside(root: string, target: string): string | null {
  const resolvedRoot = path.resolve(root)
  const resolvedTarget = path.resolve(target)
  const relative = path.relative(resolvedRoot, resolvedTarget)
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null
  return toSlashPath(relative)
}