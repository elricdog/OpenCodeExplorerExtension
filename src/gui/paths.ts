/** Shared path and viewer-tab helpers. */

const VIEWER_PREFIX = "view:"

export function basenameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export function joinPath(directory: string, relative: string): string {
  const clean = relative.split("/").join("\\")
  return `${directory.replace(/[\\/]$/, "")}\\${clean}`
}

export function viewerTabId(path: string): string {
  return `${VIEWER_PREFIX}${encodeURIComponent(path)}`
}

export function viewerPathOf(id: string): string | undefined {
  if (!id.startsWith(VIEWER_PREFIX)) return undefined
  try {
    return decodeURIComponent(id.slice(VIEWER_PREFIX.length))
  } catch {
    return undefined
  }
}