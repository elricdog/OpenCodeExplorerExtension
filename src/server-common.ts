/** Small helpers shared by the server modules. */

/** Readable error message from a node:fs error. */
export function fsErrorMessage(error: unknown): string {
  const code = (error as { code?: string }).code
  if (code === "ENOENT") return "File not found."
  if (code === "EPERM" || code === "EACCES") return "Access denied."
  if (code === "EISDIR") return "The path is a directory."
  return `Error: ${error instanceof Error ? error.message : String(error)}`
}

/** Normalizes a Windows or POSIX relative path to slash-separated form. */
export function toSlashPath(value: string): string {
  return value.split("\\").join("/")
}

/** Clamps a byte-size request between 1 and `limit`, falling back to `fallback`. */
export function clampBytes(value: number | undefined, fallback: number, limit: number): number {
  const requested = value === undefined || !Number.isFinite(value) ? fallback : Math.trunc(value)
  return Math.min(Math.max(requested, 1), limit)
}

/** Whether a byte sample contains NUL (strong signal of a binary file). */
export function containsNul(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 8192)
  for (let index = 0; index < limit; index += 1) {
    if (bytes[index] === 0) return true
  }
  return false
}