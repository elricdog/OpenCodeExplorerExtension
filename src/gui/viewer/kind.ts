/** What kind of viewer renders a file. */
export type ViewerKind = "text" | "markdown" | "image" | "csv" | "json" | "hex" | "pdf" | "audio" | "video"

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "css", "scss", "less", "html", "htm",
  "xml", "svg", "yml", "yaml", "toml", "ini", "cfg", "conf", "env", "gitignore", "editorconfig", "sh", "bash",
  "zsh", "ps1", "bat", "cmd", "py", "rb", "go", "rs", "java", "kt", "c", "h", "cpp", "hpp", "cc", "cs", "php",
  "swift", "m", "mm", "lua", "r", "sql", "graphql", "gql", "vue", "svelte", "astro", "diff", "patch", "log",
  "csv", "tsv", "properties", "gradle", "makefile", "dockerfile", "tf", "hcl", "proto", "asm", "s",
])

const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mdx"])
export const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"])
const CSV_EXTENSIONS = new Set(["csv", "tsv"])
const JSON_EXTENSIONS = new Set(["json", "jsonc", "json5"])
const PDF_EXTENSIONS = new Set(["pdf"])
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "flac", "m4a", "aac"])
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mkv", "mov", "avi"])

/** Extension of an absolute path, lowercased, without the dot. */
export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? ""
  const dot = name.lastIndexOf(".")
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ""
}

/** Picks the viewer kind for a path by extension. */
export function kindOf(path: string): ViewerKind {
  const ext = extensionOf(path)
  if (MARKDOWN_EXTENSIONS.has(ext)) return "markdown"
  if (IMAGE_EXTENSIONS.has(ext)) return "image"
  if (CSV_EXTENSIONS.has(ext)) return "csv"
  if (JSON_EXTENSIONS.has(ext)) return "json"
  if (PDF_EXTENSIONS.has(ext)) return "pdf"
  if (AUDIO_EXTENSIONS.has(ext)) return "audio"
  if (VIDEO_EXTENSIONS.has(ext)) return "video"
  if (TEXT_EXTENSIONS.has(ext)) return "text"
  return "hex"
}

/** Human-readable language label for the info bar. */
export function languageOf(path: string): string {
  return extensionOf(path) || "bin"
}