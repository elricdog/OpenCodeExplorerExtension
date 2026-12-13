/** What kind of viewer renders a file. */
export type ViewerKind = "text" | "markdown" | "image" | "csv" | "json" | "hex"

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "css", "scss", "less", "html", "htm",
  "xml", "svg", "yml", "yaml", "toml", "ini", "cfg", "conf", "env", "gitignore", "editorconfig", "sh", "bash",
  "zsh", "ps1", "bat", "cmd", "py", "rb", "go", "rs", "java", "kt", "c", "h", "cpp", "hpp", "cc", "cs", "php",
  "swift", "m", "mm", "lua", "r", "sql", "graphql", "gql", "vue", "svelte", "astro", "diff", "patch", "log",
  "csv", "tsv", "properties", "gradle", "makefile", "dockerfile", "tf", "hcl", "proto", "asm", "s",
])

const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mdx"])
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"])
const CSV_EXTENSIONS = new Set(["csv", "tsv"])
const JSON_EXTENSIONS = new Set(["json", "jsonc", "json5"])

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
  if (TEXT_EXTENSIONS.has(ext)) return "text"
  return "hex"
}

/** Human-readable language label for the info bar. */
export function languageOf(path: string): string {
  return extensionOf(path) || "bin"
}