import { basenameOf } from "../opener.js"

/** Tipus de visualitzador del panell, detectat per extensió (i proves de text). */
export type ViewerKind =
  | "image"
  | "svg"
  | "video"
  | "audio"
  | "pdf"
  | "html"
  | "markdown"
  | "csv"
  | "json"
  | "code"
  | "font"
  | "office"
  | "zip"
  | "binary"
  | "unknown"

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "tif", "tiff"])
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "mkv", "avi", "m4v", "wmv", "flv", "3gp"])
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "oga", "flac", "aac", "m4a", "opus", "wma", "aiff"])
const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mdown", "mkd", "mkdn"])
const CSV_EXTENSIONS = new Set(["csv", "tsv"])
const HTML_EXTENSIONS = new Set(["html", "htm", "xhtml"])
const FONT_EXTENSIONS = new Set(["ttf", "otf", "woff", "woff2", "eot"])
const JSON_EXTENSIONS = new Set(["json", "map"])
const OFFICE_EXTENSIONS = new Set(["docx", "docm", "xlsm", "xlsx", "pptx", "pptm"])
const ZIP_EXTENSIONS = new Set(["zip", "jar", "war", "apk", "aab"])

const BINARY_EXTENSIONS = new Set([
  "exe", "dll", "so", "dylib", "bin", "dat", "o", "obj", "lib", "a", "class", "pyc", "pyo", "beam",
  "gz", "tar", "7z", "rar", "xz", "bz2", "zst", "lz", "lz4", "cab", "iso", "dmg", "pkg", "deb", "rpm",
  "wasm", "sqlite", "sqlite3", "db", "mdb", "accdb", "pdb", "dbf", "pak", "wpk", "bundle",
  "elf", "sys", "drv", "vxd", "msi", "app", "xap", "dump", "core",
])

const CODE_EXTENSIONS = new Set([
  "js", "mjs", "cjs", "jsx", "ts", "tsx", "mts", "cts", "json", "jsonc", "json5", "map", "ipynb",
  "css", "scss", "less", "sass", "html", "htm", "xml", "svg", "vue", "svelte", "astro",
  "py", "pyi", "pyw", "rb", "go", "rs", "java", "kt", "kts", "c", "h", "cc", "cpp", "cxx", "hpp", "hh",
  "cs", "php", "pl", "pm", "lua", "r", "swift", "m", "mm", "scala", "groovy", "clj", "cljs", "cljc",
  "ex", "exs", "erl", "hrl", "hs", "lhs", "ml", "mli", "fs", "fsx", "fsi", "dart", "nim", "zig",
  "sh", "bash", "zsh", "fish", "ps1", "psm1", "psd1", "bat", "cmd",
  "yml", "yaml", "toml", "ini", "cfg", "conf", "properties", "env", "editorconfig", "gitignore",
  "gitattributes", "npmrc", "eslintignore", "dockerignore", "dockerfile", "makefile", "gradle",
  "sql", "psql", "mysql", "plsql", "graphql", "gql", "proto", "tf", "tfvars", "hcl",
  "tex", "rst", "adoc", "asciidoc", "org", "txt", "text", "log", "diff", "patch",
  "md", "markdown", "mdown", "mkd", "mkdn", "csv", "tsv",
])

const SPECIAL_FILENAMES = new Set([
  "dockerfile", "makefile", "gemfile", "rakefile", "procfile", "license", "readme", "authors",
  "changelog", "contributors", "notice", ".gitignore", ".gitattributes", ".editorconfig", ".env",
])

const MIME_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  avif: "image/avif", bmp: "image/bmp", ico: "image/x-icon", tif: "image/tiff", tiff: "image/tiff",
  svg: "image/svg+xml", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska",
  avi: "video/x-msvideo", m4v: "video/x-m4v", wmv: "video/x-ms-wmv", flv: "video/x-flv",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", flac: "audio/flac",
  aac: "audio/aac", m4a: "audio/mp4", opus: "audio/opus", wma: "audio/x-ms-wma", aiff: "audio/aiff",
  pdf: "application/pdf", html: "text/html", htm: "text/html", xhtml: "application/xhtml+xml",
  md: "text/markdown", markdown: "text/markdown", csv: "text/csv", tsv: "text/tab-separated-values",
  json: "application/json", txt: "text/plain", xml: "application/xml",
  ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2",
  eot: "application/vnd.ms-fontobject", zip: "application/zip", jar: "application/java-archive",
}

/** Extensió en minúscules d'una ruta ("", si no n'té). */
export function extensionOf(value: string): string {
  const name = basenameOf(value)
  const dot = name.lastIndexOf(".")
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ""
}

/** Tipus de visualitzador segons l'extensió; "unknown" si cal provar el contingut. */
export function kindOf(value: string): ViewerKind {
  const name = basenameOf(value).toLowerCase()
  if (SPECIAL_FILENAMES.has(name) || name.startsWith(".git")) return "code"
  const extension = extensionOf(value)
  if (!extension) return "unknown"
  if (IMAGE_EXTENSIONS.has(extension)) return "image"
  if (extension === "svg") return "svg"
  if (VIDEO_EXTENSIONS.has(extension)) return "video"
  if (AUDIO_EXTENSIONS.has(extension)) return "audio"
  if (extension === "pdf") return "pdf"
  if (HTML_EXTENSIONS.has(extension)) return "html"
  if (MARKDOWN_EXTENSIONS.has(extension)) return "markdown"
  if (CSV_EXTENSIONS.has(extension)) return "csv"
  if (JSON_EXTENSIONS.has(extension)) return "json"
  if (FONT_EXTENSIONS.has(extension)) return "font"
  if (OFFICE_EXTENSIONS.has(extension)) return "office"
  if (ZIP_EXTENSIONS.has(extension)) return "zip"
  if (BINARY_EXTENSIONS.has(extension)) return "binary"
  if (CODE_EXTENSIONS.has(extension)) return "code"
  return "unknown"
}

/** Etiqueta del tipus per a la barra d'eines. */
export function kindLabel(kind: ViewerKind): string {
  switch (kind) {
    case "image": return "image"
    case "svg": return "svg"
    case "video": return "video"
    case "audio": return "audio"
    case "pdf": return "pdf"
    case "html": return "html"
    case "markdown": return "markdown"
    case "csv": return "table"
    case "json": return "json"
    case "font": return "font"
    case "office": return "document"
    case "zip": return "archive"
    case "code": return "code"
    case "binary": return "binary"
    default: return "text"
  }
}

/** MIME per a blob URLs; segons extensió o tipus. */
export function mimeOf(value: string, kind: ViewerKind): string {
  const extension = extensionOf(value)
  const mapped = MIME_TYPES[extension]
  if (mapped) return mapped
  switch (kind) {
    case "image": return "image/png"
    case "svg": return "image/svg+xml"
    case "video": return "video/mp4"
    case "audio": return "audio/mpeg"
    case "pdf": return "application/pdf"
    case "html": return "text/html"
    default: return "application/octet-stream"
  }
}

/**
 * Descriu el tipus de fitxer pels bytes de capçalera (signatures conegudes).
 * Undefined quan cap signature no coincideix.
 */
export function detectMagic(bytes: Uint8Array): string | undefined {
  const at = (index: number) => bytes[index]
  const text = (from: number, signature: string) => {
    for (let index = 0; index < signature.length; index += 1) {
      if (at(from + index) !== signature.charCodeAt(index)) return false
    }
    return true
  }
  if (bytes.length >= 8 && text(0, "\x89PNG\r\n\x1a\n")) return "PNG"
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "JPEG"
  if (bytes.length >= 6 && text(0, "GIF8")) return "GIF"
  if (bytes.length >= 12 && text(0, "RIFF") && text(8, "WEBP")) return "WebP"
  if (bytes.length >= 12 && text(0, "RIFF") && text(8, "WAVE")) return "WAV"
  if (bytes.length >= 4 && text(0, "%PDF")) return "PDF"
  if (bytes.length >= 4 && text(0, "PK\u0003\u0004")) return "ZIP / OOXML"
  if (bytes.length >= 6 && text(0, "Rar!\x1a\n")) return "RAR"
  if (bytes.length >= 6 && text(0, "7z\xbc\xaf\x27\x1c")) return "7-Zip"
  if (bytes.length >= 2 && at(0) === 0x1f && at(1) === 0x8b) return "GZIP"
  if (bytes.length >= 4 && text(0, "BZh")) return "BZIP2"
  if (bytes.length >= 4 && text(0, "\x7fELF")) return "ELF"
  if (bytes.length >= 2 && at(0) === 0x4d && at(1) === 0x5a) return "PE / DOS (MZ)"
  if (bytes.length >= 4 && text(0, "\xca\xfe\xba\xbe")) return "Mach-O / Java class"
  if (bytes.length >= 4 && text(0, "\xce\xfa\xed\xfe")) return "Mach-O"
  if (bytes.length >= 4 && text(0, "\xcf\xfa\xed\xfe")) return "Mach-O (64 bits)"
  if (bytes.length >= 8 && text(0, "\x00asm\x01\x00\x00\x00")) return "WebAssembly"
  if (bytes.length >= 16 && text(0, "SQLite format 3")) return "SQLite 3"
  if (bytes.length >= 8 && text(4, "ftyp")) return "MP4 / MOV"
  if (bytes.length >= 4 && text(0, "\x1aE\xdf\xa3")) return "Matroska / WebM"
  if (bytes.length >= 4 && text(0, "OggS")) return "OGG"
  if (bytes.length >= 4 && text(0, "fLaC")) return "FLAC"
  if (bytes.length >= 3 && text(0, "ID3")) return "MP3 (ID3)"
  if (bytes.length >= 2 && at(0) === 0xff && (at(1) & 0xe0) === 0xe0) return "MP3"
  if (bytes.length >= 5 && text(0, "<?xml")) return "XML"
  if (bytes.length >= 3 && at(0) === 0xef && at(1) === 0xbb && at(2) === 0xbf) return "UTF-8 (BOM)"
  if (bytes.length >= 2 && at(0) === 0xff && at(1) === 0xfe) return "UTF-16 LE"
  if (bytes.length >= 2 && at(0) === 0xfe && at(1) === 0xff) return "UTF-16 BE"
  return undefined
}

/** Entropia de Shannon (0–8 bits per byte) d'una mostra. */
export function entropyOf(bytes: Uint8Array): number {
  if (bytes.length === 0) return 0
  const counts = new Uint32Array(256)
  for (let index = 0; index < bytes.length; index += 1) counts[bytes[index]] += 1
  let entropy = 0
  const total = bytes.length
  for (let value = 0; value < 256; value += 1) {
    const count = counts[value]
    if (count === 0) continue
    const probability = count / total
    entropy -= probability * Math.log2(probability)
  }
  return entropy
}
