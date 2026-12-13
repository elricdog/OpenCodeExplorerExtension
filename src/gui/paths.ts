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