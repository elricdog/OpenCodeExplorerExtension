/** Shared path and viewer-tab helpers. */

const VIEWER_PREFIX = "view:"

export function basenameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export function joinPath(directory: string, relative: string): string {
  const clean = relative.split("/").join("\\")
  return `${directory.replace(/[\\/]$/, "")}\\${clean}`
}

const EDIT_SUFFIX = ":edit"

export function viewerTabId(path: string, edit = false): string {
  return `${VIEWER_PREFIX}${encodeURIComponent(path)}${edit ? EDIT_SUFFIX : ""}`
}

export function viewerPathOf(id: string): string | undefined {
  if (!id.startsWith(VIEWER_PREFIX)) return undefined
  const raw = id.slice(VIEWER_PREFIX.length)
  const body = raw.endsWith(EDIT_SUFFIX) ? raw.slice(0, -EDIT_SUFFIX.length) : raw
  try {
    return decodeURIComponent(body)
  } catch {
    return undefined
  }
}

export function viewerIsEdit(id: string): boolean {
  return id.startsWith(VIEWER_PREFIX) && id.endsWith(EDIT_SUFFIX)
}

/** Path segments, separators normalised to "/". */
export function segments(path: string): string[] {
  return path.split(/[\\/]+/).filter(Boolean)
}

/** Parent directory of a path ("" when at a root); keeps the input's separator style. */
export function parentOf(path: string): string {
  const parts = segments(path)
  parts.pop()
  const sep = path.includes("\\") ? "\\" : "/"
  return (path.startsWith("/") ? "/" : "") + parts.join(sep)
}

/** Normalise separators to "/" for comparisons (git paths, archive keys). */
export function normPath(path: string): string {
  return path.split("\\").join("/")
}

const ARCHIVE_RE = /\.(zip|rar)$/i

/** True when the path is a zip/rar archive or lives inside one. */
export function isArchivePath(value: string): boolean {
  return ARCHIVE_RE.test(value) || value.includes(".zip/") || value.includes(".rar/")
}

/** Splits "archive.zip/inner/dir" into { archive, inner }. */
export function splitArchive(value: string): { archive: string; inner: string } | undefined {
  const m = /^(.*\.(?:zip|rar))(?:[\\/](.*))?$/.exec(value)
  if (!m) return undefined
  return { archive: m[1], inner: m[2] ?? "" }
}

/** Extension of an absolute path, lowercased, without the dot. */
export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? ""
  const dot = name.lastIndexOf(".")
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ""
}