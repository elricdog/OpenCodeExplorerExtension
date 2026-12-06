/**
 * Extracció d'esquema (símbols) de codi per a el desplegable «Outline» del
 * visualitzador de codi: heurística per llenguatge amb expressions regulars,
 * sense dependències de parseig complet.
 */

export type OutlineKind = "function" | "class" | "type" | "other"

export interface OutlineSymbol {
  name: string
  kind: OutlineKind
  /** Índex de línia (base 0). */
  line: number
}

interface OutlineRule {
  re: RegExp
  kind: OutlineKind
  /** Grup de la captura amb el nom (per defecte 1). */
  group?: number
}

const rule = (source: string, kind: OutlineKind, group = 1): OutlineRule => ({
  re: new RegExp(source),
  kind,
  group,
})

const JS_OUTLINE: OutlineRule[] = [
  rule(String.raw`^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+([A-Za-z_$][\w$]*)`, "function"),
  rule(
    String.raw`^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)`,
    "function",
  ),
  rule(String.raw`^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)`, "class"),
  rule(String.raw`^\s*(?:export\s+)?(?:declare\s+)?(?:interface|type|enum|namespace|module)\s+([A-Za-z_$][\w$]*)`, "type"),
  rule(
    String.raw`^\s{2,}(?!(?:if|for|while|switch|catch|return|new|delete|typeof|await|yield|function|class)\b)(?:(?:public|private|protected|static|async|get|set|override|readonly|abstract|declare)\s+)*(?:\*\s*)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::\s*[^{;]+)?\{`,
    "function",
  ),
]

const PYTHON_OUTLINE: OutlineRule[] = [
  rule(String.raw`^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)`, "function"),
  rule(String.raw`^\s*class\s+([A-Za-z_]\w*)`, "class"),
]

const CFAMILY_OUTLINE: OutlineRule[] = [
  rule(String.raw`^\s*(?:(?:pub|async|unsafe|extern|open|override|static|virtual|inline|constexpr|export|declare|final|abstract|sealed|data|value|partial|record|internal|protected|private|public|companion|suspend|operator|explicit|implicit|template|typename|concept|auto|global)\s+)*(?:fn|func|fun|def)\s+([A-Za-z_]\w*)`, "function"),
  rule(String.raw`^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)`, "function"),
  rule(String.raw`^\s*(?:(?:pub|public|private|protected|internal|abstract|sealed|open|data|value|final|static|partial|record|extern|export|declare|global|template|typename|concept|frozen|copy|clone|eq|serde|derive)\s*(?:\([^\)]*\))?\s+)*(?:class|struct|interface|trait|enum|union|type|namespace|package|module|impl)\s+([A-Za-z_][\w$:]*)`, "type"),
  rule(String.raw`^\s*(?:class|struct|interface|enum)\s+([A-Za-z_][\w$]*)`, "class"),
]

const RUBY_OUTLINE: OutlineRule[] = [
  rule(String.raw`^\s*def\s+(?:self\.)?([A-Za-z_]\w*[?!=]?|initialize)`, "function"),
  rule(String.raw`^\s*(?:class|module)\s+([A-Za-z_]\w*)`, "class"),
]

const LUA_OUTLINE: OutlineRule[] = [
  rule(String.raw`^\s*(?:local\s+)?function\s+([\w.:]+)`, "function"),
]

const SHELL_OUTLINE: OutlineRule[] = [
  rule(String.raw`^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\s*\)\s*\{`, "function"),
]

const GENERIC_OUTLINE: OutlineRule[] = [
  rule(String.raw`^\s*(?:export\s+)?(?:def|func|fn|fun|class|struct|interface|enum|type|namespace|module|package|procedure|sub)\s+([A-Za-z_][\w$:.]*)`, "other"),
]

const OUTLINE_BY_LANGUAGE: Record<string, OutlineRule[]> = {
  javascript: JS_OUTLINE,
  typescript: JS_OUTLINE,
  python: PYTHON_OUTLINE,
  cfamily: CFAMILY_OUTLINE,
  ruby: RUBY_OUTLINE,
  lua: LUA_OUTLINE,
  shell: SHELL_OUTLINE,
  powershell: SHELL_OUTLINE,
  batch: SHELL_OUTLINE,
}

const MAX_SYMBOLS = 500

/** Cometes de comentari per línia (heurística per ometre declaracions dins comentaris). */
const COMMENT_START = /^\s*(?:\/\/|\/\*|\*|#|--|;|<!--)/

/**
 * Extreu els símbols declarats a `text` per a la llengua `language`.
 * Primera regla que coincideix guanya per línia; màxim 500 símbols.
 */
export function extractOutline(text: string, language: string): OutlineSymbol[] {
  const rules = OUTLINE_BY_LANGUAGE[language] ?? GENERIC_OUTLINE
  const lines = text.split("\n")
  const symbols: OutlineSymbol[] = []
  const seen = new Set<string>()
  for (let index = 0; index < lines.length && symbols.length < MAX_SYMBOLS; index += 1) {
    const line = lines[index]
    if (COMMENT_START.test(line)) continue
    for (const item of rules) {
      const match = item.re.exec(line)
      if (!match) continue
      const name = match[item.group ?? 1]
      if (!name) continue
      const key = `${name}:${index}`
      if (seen.has(key)) break
      seen.add(key)
      symbols.push({ name, kind: item.kind, line: index })
      break
    }
  }
  return symbols
}
