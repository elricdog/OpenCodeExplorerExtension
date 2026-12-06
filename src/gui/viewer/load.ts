import {
  PersonalTools,
  type FsReadBytesResult,
  type FsReadTextResult,
  type FsStatResult,
  type GitDiffResult,
  type GitFileHistoryResult,
  type SearchInFilesResult,
} from "../../rpc.js"

/**
 * Vista tipada del client RPC del plugin. L'esquema del contracte és JSON pla
 * (no un Schema d'effect), i l'SDK hi infereix "unknown"; aquest wrapper
 * retorna els tipus reals dels resultats.
 */
export interface ToolsRpc {
  fsStat(input: { path: string }): Promise<FsStatResult>
  fsReadText(input: { path: string; maxBytes?: number }): Promise<FsReadTextResult>
  fsReadBytes(input: { path: string; offset?: number; maxBytes?: number }): Promise<FsReadBytesResult>
  searchInFiles(input: {
    query: string
    directory: string
    isRegex?: boolean
    caseSensitive?: boolean
    maxResults?: number
  }): Promise<SearchInFilesResult>
  gitDiff(input: { path: string; base?: string; otherPath?: string; maxBytes?: number }): Promise<GitDiffResult>
  gitFileHistory(input: { path: string; maxCount?: number }): Promise<GitFileHistoryResult>
}

export function toolsRpc(client: { rpc: (definition: typeof PersonalTools) => unknown }): ToolsRpc {
  return client.rpc(PersonalTools) as unknown as ToolsRpc
}

/** Decodifica base64 a bytes. */
export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Crea un blob URL a partir de bytes; el caller el revoca quan ja no el necessita. */
export function bytesToBlobUrl(bytes: Uint8Array, mime: string): string {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return URL.createObjectURL(new Blob([buffer], { type: mime }))
}

/** Durada en mm:ss. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return ""
  const minutes = Math.floor(seconds / 60)
  const rest = Math.floor(seconds % 60)
  return `${minutes}:${String(rest).padStart(2, "0")}`
}
