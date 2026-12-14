import { promises as fs } from "node:fs"
import { fsErrorMessage } from "./server-common.js"

/** Error marker the GUI understands as "the file changed on disk". */
const CONFLICT_ERROR = "conflict"

/** Returns the conflict marker when `expected` does not match the file's current mtime. */
async function checkMtime(file: string, expected: number | undefined): Promise<string | undefined> {
  if (expected === undefined) return undefined
  try {
    const stat = await fs.stat(file)
    return Math.abs(stat.mtimeMs - expected) < 1000 ? undefined : CONFLICT_ERROR
  } catch {
    return CONFLICT_ERROR
  }
}

/** Encodes text with the requested encoding; undefined when the encoding is not writable. */
function encodeText(text: string, encoding: string): Buffer | undefined {
  switch (encoding) {
    case "utf-8":
      return Buffer.from(text, "utf8")
    case "utf-8-bom":
      return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, "utf8")])
    case "utf-16le":
      return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")])
    case "utf-16be": {
      const little = Buffer.from(text, "utf16le")
      const big = Buffer.alloc(little.length)
      for (let index = 0; index + 1 < little.length; index += 2) {
        big[index] = little[index + 1]
        big[index + 1] = little[index]
      }
      return Buffer.concat([Buffer.from([0xfe, 0xff]), big])
    }
    default:
      return undefined
  }
}

export async function writeTextFile(
  file: string,
  text: string,
  encoding: string | undefined,
  expected: number | undefined,
): Promise<{ ok: boolean; error?: string }> {
  const buffer = encodeText(text, encoding ?? "utf-8")
  if (!buffer) return { ok: false, error: `encoding not writable: ${encoding}` }
  const conflict = await checkMtime(file, expected)
  if (conflict) return { ok: false, error: conflict }
  try {
    await fs.writeFile(file, buffer)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function writeBytesFile(
  file: string,
  offset: number,
  data: string,
  expected: number | undefined,
): Promise<{ ok: boolean; error?: string }> {
  const conflict = await checkMtime(file, expected)
  if (conflict) return { ok: false, error: conflict }
  try {
    const chunk = Buffer.from(data, "base64")
    const stat = await fs.stat(file)
    if (offset < 0 || offset + chunk.length > stat.size) return { ok: false, error: "chunk outside file size" }
    const handle = await fs.open(file, "r+")
    try {
      await handle.write(chunk, 0, chunk.length, offset)
    } finally {
      await handle.close()
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}