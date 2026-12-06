import type { SessionRef } from "@opencode/plugin/gui"

/** Normalitza una ruta Windows o POSIX amb separadors "/". */
export function toSlash(value: string): string {
  return value.split("\\").join("/")
}

/** Prefix dels ids de pestanya del visualitzador. */
export const VIEWER_PREFIX = "view:"

/** Id de pestanya canònic per a una ruta absoluta (camí amb slashes, codificat). */
export function viewerTabId(absolutePath: string): string {
  return VIEWER_PREFIX + encodeURIComponent(toSlash(absolutePath))
}

/** Ruta absoluta d'un id de pestanya del visualitzador, o undefined si no en és un. */
export function pathFromViewerTabId(id: string): string | undefined {
  if (!id.startsWith(VIEWER_PREFIX)) return undefined
  try {
    return decodeURIComponent(id.slice(VIEWER_PREFIX.length))
  } catch {
    return undefined
  }
}

/** Forma canònica d'un id desat del panell visualitzador. */
export function canonicalViewerTabId(id: string): string {
  const target = pathFromViewerTabId(id)
  return target ? viewerTabId(target) : id
}

/** Clau de layout per obrir una pestanya del visualitzador. */
export function viewerKey(pluginId: string, absolutePath: string): string {
  return `${pluginId}:${viewerTabId(absolutePath)}`
}

interface ViewerLayout {
  open(key: string, session: SessionRef, options?: { tab?: "open" | "preview" | "append" | "select"; background?: boolean }): void
}

export type { ViewerLayout }

/** Obre un fitxer qualsevol del disc al panell Visualitzador de la sessió. */
export function openInViewer(
  ctx: { id: string; layout: ViewerLayout },
  absolutePath: string,
  session: SessionRef,
  options?: { tab?: "open" | "select"; background?: boolean },
): void {
  ctx.layout.open(viewerKey(ctx.id, absolutePath), session, options ?? { tab: "open" })
}

/** Uneix un directori absolut amb una ruta relativa (tots dos amb barres qualsevol). */
export function joinPath(directory: string, relative: string): string {
  const left = toSlash(directory).replace(/\/+$/, "")
  const right = toSlash(relative).replace(/^\/+/, "")
  return right ? `${left}/${right}` : left
}

/** Nom de fitxer d'una ruta (sense directoris). */
export function basenameOf(value: string): string {
  const trimmed = toSlash(value).replace(/\/+$/, "")
  const index = trimmed.lastIndexOf("/")
  return index >= 0 ? trimmed.slice(index + 1) : trimmed
}

/** Directori pare d'una ruta absoluta amb barres. */
export function dirnameOf(value: string): string {
  const trimmed = toSlash(value).replace(/\/+$/, "")
  const index = trimmed.lastIndexOf("/")
  if (index < 0) return ""
  if (index === 0) return "/"
  return trimmed.slice(0, index)
}

/**
 * Ruta relativa de `absolute` dins de `root`, o undefined si hi és fora.
 * Comparació insensible a majúscules (Windows).
 */
export function relativeToRoot(root: string, absolute: string): string | undefined {
  const left = toSlash(root).replace(/\/+$/, "")
  const right = toSlash(absolute)
  if (right.length > left.length && right[left.length] === "/" && right.slice(0, left.length) === left) {
    return right.slice(left.length + 1)
  }
  const lowerLeft = left.toLowerCase()
  const lowerRight = right.toLowerCase()
  if (
    lowerRight.length > lowerLeft.length &&
    lowerRight[lowerLeft.length] === "/" &&
    lowerRight.slice(0, lowerLeft.length) === lowerLeft
  ) {
    return right.slice(left.length + 1)
  }
  return undefined
}

/** Resol una ruta relativa (pot contenir ".." i "%" codificat) contra un directori base. */
export function resolveAgainst(baseDir: string, relative: string): string | undefined {
  if (!relative || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(relative) || relative.startsWith("/")) return undefined
  let decoded: string
  try {
    decoded = decodeURIComponent(relative)
  } catch {
    decoded = relative
  }
  const segments = dirnameOf(baseDir).split("/").filter((segment) => segment !== "")
  for (const part of decoded.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      segments.pop()
      continue
    }
    segments.push(part)
  }
  return `/${segments.join("/")}`
}

/** Mida legible (KiB/MiB/…). */
export function formatBytes(size: number, locale: string): string {
  if (size < 1024) return `${size} B`
  const units = ["KiB", "MiB", "GiB", "TiB"]
  const exponent = Math.min(units.length, Math.floor(Math.log2(size) / 10))
  const value = size / 1024 ** exponent
  const formatted = new Intl.NumberFormat(locale, { maximumFractionDigits: value >= 100 || exponent === 0 ? 0 : 1 }).format(value)
  return `${formatted} ${units[exponent - 1]}`
}
