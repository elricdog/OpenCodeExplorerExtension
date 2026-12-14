import { extensionOf } from "./viewer/kind.js"

/** Themed (monochrome, currentColor) file icons, replacing emoji. */
const PATHS: { test: RegExp; d: string }[] = [
  { test: /\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i, d: "M2 3h12v10H2z M2 10l3-3 2 2 3-3 4 4" },
  { test: /\.(mp3|wav|ogg|flac|m4a|aac)$/i, d: "M6 3v8a2 2 0 1 1-1-1.7V3l8-2v8a2 2 0 1 1-1-1.7V4" },
  { test: /\.(mp4|webm|mkv|mov|avi)$/i, d: "M3 3h10v10H3z M7 6l4 2-4 2z" },
  { test: /\.(zip|tar|gz|tgz|7z|rar)$/i, d: "M3 2h10v12H3z M8 2v3 M8 6v3 M8 10v2" },
  { test: /\.pdf$/i, d: "M4 2h6l3 3v9H4z M8 2v4h4" },
  { test: /\.(csv|tsv|xlsx?|ods)$/i, d: "M2 3h12v10H2z M2 7h12 M7 3v10" },
  { test: /\.(json|jsonc|json5|ya?ml|toml)$/i, d: "M6 3c-2 0-2 2-2 3s1 2 1 2-1 1-1 2 0 3 2 3 M10 3c2 0 2 2 2 3s-1 2-1 2 1 1 1 2 0 3-2 3" },
  { test: /\.(md|markdown|mdx)$/i, d: "M2 4h12v8H2z M4 10V6l2 2 2-2v4 M11 6v4 M11 10l-1-1" },
  { test: /\.(js|ts|tsx|jsx|py|rb|go|rs|c|h|cpp|hpp|cc|cs|php|sh|html|css|xml|java|kt|swift|lua|r|sql)$/i, d: "M6 4l-3 4 3 4 M10 4l3 4-3 4" },
]

/** Returns an SVG icon path for a file name (folder handled separately). */
export function iconPathFor(name: string): string {
  for (const entry of PATHS) if (entry.test.test(name)) return entry.d
  return "M4 2h6l3 3v9H4z M8 2v4h4" // generic document
}

export const FOLDER_PATH = "M2 4h4l2 2h6v8H2z"

export function iconFor(name: string, type: "file" | "directory"): string {
  return type === "directory" ? FOLDER_PATH : iconPathFor(name)
}

export { extensionOf }