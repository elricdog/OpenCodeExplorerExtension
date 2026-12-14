import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

const MAX_BYTES = 2 * 1024 * 1024

/** Log file path; override with the OPENCODE_EXPLORER_LOG environment variable. */
export function logFile(): string {
  return process.env.OPENCODE_EXPLORER_LOG || path.join(os.tmpdir(), "opencode", "opencode-explorer.log")
}

/** Serializes log payloads: errors keep message+stack, everything else JSON. */
function serialize(data: unknown): string {
  if (data instanceof Error) return `${data.message}\n${data.stack ?? ""}`
  try {
    return JSON.stringify(data) ?? String(data)
  } catch {
    return "[unserializable]"
  }
}

let queue: Promise<void> = Promise.resolve()

/** Appends one line to the log file (rotating at 2 MB); never throws. */
export function logLine(scope: string, message: string, data?: unknown): void {
  let line = `${new Date().toISOString()} [info] ${scope}: ${message}`
  if (data !== undefined) line += ` | ${serialize(data)}`
  queue = queue.then(async () => {
    try {
      const file = logFile()
      await fs.mkdir(path.dirname(file), { recursive: true })
      try {
        const stat = await fs.stat(file)
        if (stat.size > MAX_BYTES) await fs.rename(file, `${file}.1`)
      } catch {
        // No file yet: nothing to rotate.
      }
      await fs.appendFile(file, `${line}\n`)
    } catch {
      // Logging must never break the plugin.
    }
  })
}