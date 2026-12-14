import { extensionOf } from "./paths.js"

/** One themed icon: an SVG path plus its category color. */
export interface FileIcon {
  d: string
  color: string
}

/** Colored file icons by category (line art, stroked with `color`). */
const PATHS: { test: RegExp; d: string; color: string }[] = [
  { test: /\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i, d: "M2 3h12v10H2z M2 10l3-3 2 2 3-3 4 4", color: "#8b5cf6" },
  { test: /\.(mp3|wav|ogg|flac|m4a|aac)$/i, d: "M6 3v8a2 2 0 1 1-1-1.7V3l8-2v8a2 2 0 1 1-1-1.7V4", color: "#ec4899" },
  { test: /\.(mp4|webm|mkv|mov|avi)$/i, d: "M3 3h10v10H3z M7 6l4 2-4 2z", color: "#ef4444" },
  { test: /\.(zip|tar|gz|tgz|7z|rar)$/i, d: "M3 2h10v12H3z M8 2v3 M8 6v3 M8 10v2", color: "#f97316" },
  { test: /\.pdf$/i, d: "M4 2h6l3 3v9H4z M8 2v4h4", color: "#dc2626" },
  { test: /\.(csv|tsv|xlsx?|ods)$/i, d: "M2 3h12v10H2z M2 7h12 M7 3v10", color: "#22c55e" },
  { test: /\.(json|jsonc|json5|ya?ml|toml)$/i, d: "M6 3c-2 0-2 2-2 3s1 2 1 2-1 1-1 2 0 3 2 3 M10 3c2 0 2 2 2 3s-1 2-1 2 1 1 1 2 0 3-2 3", color: "#06b6d4" },
  { test: /\.(md|markdown|mdx)$/i, d: "M2 4h12v8H2z M4 10V6l2 2 2-2v4 M11 6v4 M11 10l-1-1", color: "#3b82f6" },
  { test: /\.(js|ts|tsx|jsx|py|rb|go|rs|c|h|cpp|hpp|cc|cs|php|sh|html|css|xml|java|kt|swift|lua|r|sql)$/i, d: "M6 4l-3 4 3 4 M10 4l3 4-3 4", color: "#6366f1" },
]

const GENERIC: FileIcon = { d: "M4 2h6l3 3v9H4z M8 2v4h4", color: "#94a3b8" }
const FOLDER: FileIcon = { d: "M2 4h4l2 2h6v8H2z", color: "#eab308" }

/** Returns the colored icon for a file name (folder handled separately). */
export function iconFor(name: string, type: "file" | "directory"): FileIcon {
  if (type === "directory") return FOLDER
  for (const entry of PATHS) if (entry.test.test(name)) return { d: entry.d, color: entry.color }
  return GENERIC
}

export { extensionOf }