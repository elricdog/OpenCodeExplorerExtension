import { basenameOf } from "../opener.js"

/** Un token resolt pel tokenitzador: rang [start, end) amb classe CSS. */
export interface Token {
  start: number
  end: number
  cls: string
}

interface Rule {
  re: RegExp
  cls: string
}

const rule = (source: string, cls: string, flags = "y"): Rule => ({ re: new RegExp(source, flags), cls })

const JS_RULES: Rule[] = [
  rule(String.raw`//[^\n]*`, "comment"),
  rule(String.raw`/\*[\s\S]*?(?:\*\/|$)`, "comment"),
  // El backtick s'escriu com \x60 per no tancar la plantilla String.raw.
  rule(String.raw`\x60(?:\\[\s\S]|[^\\\x60])*\x60`, "string"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(String.raw`'(?:\\[\s\S]|[^'\\\n])*'?`, "string"),
  rule(
    String.raw`\b(?:const|let|var|function|return|if|else|for|while|do|switch|case|default|break|continue|new|delete|typeof|instanceof|in|of|this|super|null|undefined|true|false|class|extends|implements|interface|type|enum|namespace|module|declare|abstract|private|protected|public|readonly|static|get|set|async|await|yield|try|catch|finally|throw|as|satisfies|keyof|is|never|unknown|any|string|number|boolean|symbol|bigint|object|void|from|import|export|with|using|debugger|arguments)\b`,
    "keyword",
  ),
  rule(String.raw`(?<![\w$])\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?n?\b`, "number"),
  rule(String.raw`@[A-Za-z_$][\w$]*`, "annotation"),
  rule(String.raw`[A-Za-z_$][\w$]*(?=\s*\()`, "function"),
  rule(String.raw`\b[A-Z][\w$]*\b`, "type"),
  rule(String.raw`[{}()[\];,]`, "punctuation"),
  rule(String.raw`[+\-*/%=<>!&|^~?:]`, "operator"),
]

const PYTHON_RULES: Rule[] = [
  rule(String.raw`#[^\n]*`, "comment"),
  rule(String.raw`[rRbBuUfF]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?''')`, "string"),
  rule(String.raw`[rRbBuUfF]{0,2}"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(String.raw`[rRbBuUfF]{0,2}'(?:\\[\s\S]|[^'\\\n])*'?`, "string"),
  rule(
    String.raw`\b(?:def|class|return|if|elif|else|for|while|break|continue|pass|import|from|as|try|except|finally|raise|with|lambda|yield|global|nonlocal|assert|del|not|and|or|is|None|True|False|async|await|match|case|in)\b`,
    "keyword",
  ),
  rule(String.raw`(?<![\w.])\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?[jJ]?\b`, "number"),
  rule(String.raw`@[A-Za-z_][\w.]*`, "annotation"),
  rule(String.raw`[A-Za-z_]\w*(?=\s*\()`, "function"),
  rule(String.raw`\b[A-Z]\w*\b`, "type"),
  rule(String.raw`[{}()[\],:]`, "punctuation"),
]

const JSON_RULES: Rule[] = [
  rule(String.raw`"(?:\\[\s\S]|[^"\\])*"(?=\s*:)`, "property"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\])*"`, "string"),
  rule(String.raw`\b(?:true|false|null)\b`, "keyword"),
  rule(String.raw`(?<![\w.])-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b`, "number"),
  rule(String.raw`[{}()[\],:]`, "punctuation"),
]

const CSS_RULES: Rule[] = [
  rule(String.raw`/\*[\s\S]*?(?:\*\/|$)`, "comment"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(String.raw`'(?:\\[\s\S]|[^'\\\n])*'?`, "string"),
  rule(String.raw`@[a-zA-Z-]+`, "keyword"),
  rule(String.raw`#[0-9a-fA-F]{3,8}\b`, "number"),
  rule(
    String.raw`(?<![\w-])\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|vmin|vmax|pt|cm|mm|in|pc|ex|ch|s|ms|deg|rad|grad|turn|fr|dpi|dppx|dpcm)?\b`,
    "number",
  ),
  rule(String.raw`--[\w-]+`, "property"),
  rule(String.raw`[a-zA-Z-]+(?=\()`, "function"),
  rule(String.raw`[a-zA-Z-]+(?=\s*:)`, "property"),
  rule(String.raw`[.#][\w-]+`, "type"),
  rule(String.raw`[{}();:,]`, "punctuation"),
  rule(String.raw`[+>*~=!]`, "operator"),
]

const HTML_RULES: Rule[] = [
  rule(String.raw`<!--[\s\S]*?(?:-->|$)`, "comment"),
  rule(String.raw`<!\[CDATA\[[\s\S]*?(?:\]\]|$)`, "string"),
  rule(String.raw`<![^>]*>?`, "keyword"),
  rule(String.raw`<\/?[A-Za-z][\w:.-]*`, "tag"),
  rule(String.raw`[A-Za-z_][\w:.-]*(?=\s*=)`, "property"),
  rule(String.raw`"(?:[^"\\]|\\.)*"?`, "string"),
  rule(String.raw`'(?:[^'\\]|\\.)*'?`, "string"),
  rule(String.raw`\/?>`, "tag"),
  rule(String.raw`&[a-zA-Z#\d]+;`, "variable"),
]

const SHELL_RULES: Rule[] = [
  rule(String.raw`#[^\n]*`, "comment"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\])*"?`, "string"),
  rule(String.raw`'[^']*'?`, "string"),
  rule(String.raw`\$\{[^}]*\}|\$[A-Za-z_]\w*|\$[\d@*#?$!-]`, "variable"),
  rule(
    String.raw`\b(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|function|return|exit|break|continue|in|export|local|readonly|declare|typeset|set|unset|shift|source|alias|unalias|eval|exec|trap|wait|sleep|test|echo|printf|cd|pwd|read|getopts|select|time|mapfile|readarray)\b`,
    "keyword",
  ),
  rule(String.raw`(?<![\w.])\d+(?:\.\d+)?\b`, "number"),
  rule(String.raw`[|&;<>()\[\]{}]`, "operator"),
]

const YAML_RULES: Rule[] = [
  rule(String.raw`#[^\n]*`, "comment"),
  rule(String.raw`^(?:---|\.\.\.)[^\n]*`, "keyword", "my"),
  rule(String.raw`^[ \t]*(?:- )?[A-Za-z_][\w.\-/ ]*(?=\s*:(?:\s|$))`, "property", "my"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(String.raw`'(?:[^']|'')*'?`, "string"),
  rule(String.raw`\b(?:true|false|null|yes|no|on|off)\b`, "keyword", "iy"),
  rule(String.raw`(?<![\w.])\d+(?:\.\d+)?\b`, "number"),
  rule(String.raw`[&*][\w-]+`, "type"),
  rule(String.raw`^[ \t]*-[ \t]`, "operator", "my"),
  rule(String.raw`[:|>{}]`, "punctuation"),
]

const INI_RULES: Rule[] = [
  rule(String.raw`^[ \t]*[;#][^\n]*`, "comment", "my"),
  rule(String.raw`\[[^\]\n]*\]`, "type"),
  rule(String.raw`^[ \t]*[\w.\-"/]+(?=[ \t]*=)`, "property", "my"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(String.raw`'(?:[^'\n])*'?`, "string"),
  rule(String.raw`\b(?:true|false|yes|no|on|off)\b`, "keyword", "iy"),
  rule(String.raw`(?<![\w.])\d+(?:\.\d+)?\b`, "number"),
  rule(String.raw`=`, "operator"),
]

const SQL_RULES: Rule[] = [
  rule(String.raw`--[^\n]*`, "comment"),
  rule(String.raw`/\*[\s\S]*?(?:\*\/|$)`, "comment"),
  rule(String.raw`'(?:''|[^'])*'?`, "string"),
  rule(String.raw`"(?:[^"]|"")*"?`, "string"),
  rule(
    String.raw`\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TEMPORARY|TABLE|ALTER|DROP|RENAME|ADD|COLUMN|INDEX|VIEW|TRIGGER|PROCEDURE|JOIN|INNER|LEFT|RIGHT|FULL|OUTER|CROSS|ON|AS|AND|OR|NOT|NULL|IS|IN|LIKE|ILIKE|BETWEEN|EXISTS|HAVING|GROUP|BY|ORDER|ASC|DESC|LIMIT|OFFSET|FETCH|NEXT|ROWS|ONLY|UNION|ALL|DISTINCT|CASE|WHEN|THEN|ELSE|END|PRIMARY|KEY|FOREIGN|REFERENCES|CONSTRAINT|DEFAULT|UNIQUE|CHECK|CASCADE|RESTRICT|TRANSACTION|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|GRANT|REVOKE|WITH|RECURSIVE|RETURNING|CONFLICT|DO|NOTHING|RETURN)\b`,
    "keyword",
    "iy",
  ),
  rule(
    String.raw`\b(?:COUNT|SUM|AVG|MIN|MAX|COALESCE|CAST|CONVERT|NOW|LENGTH|SUBSTRING|TRIM|UPPER|LOWER|ROUND|ABS|IFNULL|ISNULL)\b(?=\s*\()`,
    "function",
    "iy",
  ),
  rule(String.raw`(?<![\w.])\d+(?:\.\d+)?\b`, "number"),
  rule(String.raw`[(),;]`, "punctuation"),
]

const GRAPHQL_RULES: Rule[] = [
  rule(String.raw`#[^\n]*`, "comment"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(
    String.raw`\b(?:query|mutation|subscription|fragment|type|interface|enum|input|scalar|schema|extend|implements|repeatable|on|true|false|null)\b`,
    "keyword",
  ),
  rule(String.raw`@[A-Za-z_]\w*`, "annotation"),
  rule(String.raw`\$[A-Za-z_]\w*`, "variable"),
  rule(String.raw`(?<![\w.])\d+(?:\.\d+)?\b`, "number"),
  rule(String.raw`[{}()[\]:!=|&]`, "punctuation"),
]

const CFAMILY_RULES: Rule[] = [
  rule(String.raw`//[^\n]*`, "comment"),
  rule(String.raw`/\*[\s\S]*?(?:\*\/|$)`, "comment"),
  rule(String.raw`^[ \t]*#[a-z]+`, "keyword", "my"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(String.raw`'(?:\\[\s\S]|[^'\\\n])'?`, "string"),
  rule(String.raw`\$[A-Za-z_]\w*`, "variable"),
  rule(
    String.raw`\b(?:if|else|for|while|do|switch|case|default|break|continue|return|struct|class|interface|enum|union|typedef|sizeof|static|const|constexpr|volatile|register|extern|inline|virtual|override|final|abstract|sealed|open|public|private|protected|internal|friend|namespace|using|include|define|pragma|import|export|package|func|fn|fun|var|val|let|mut|ref|move|impl|trait|pub|use|mod|type|where|async|await|match|loop|new|delete|this|self|Self|null|nullptr|nil|None|true|false|True|False|boolean|bool|char|double|float|int|long|short|void|string|String|object|any|auto|template|typename|concept|requires|operator|explicit|implicit|goto|try|catch|finally|throw|throws|synchronized|instanceof|as|is|in|of|and|or|not|del|pass|raise|lambda|global|nonlocal|assert|defer|go|chan|select|map|range|make|panic|recover|init|deinit|guard|repeat|until|elseif|endif|when|super|extends|implements)\b`,
    "keyword",
  ),
  rule(String.raw`(?<![\w$])\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?[uUlLfFdD]*\b`, "number"),
  rule(String.raw`[A-Za-z_]\w*(?=\s*\()`, "function"),
  rule(String.raw`\b[A-Z][\w]*\b`, "type"),
  rule(String.raw`[{}()[\];,.]`, "punctuation"),
  rule(String.raw`[+\-*/%=<>!&|^~?:]`, "operator"),
]

const RUBY_RULES: Rule[] = [
  rule(String.raw`#[^\n]*`, "comment"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\])*"?`, "string"),
  rule(String.raw`'(?:[^'\\]|\\.)*'?`, "string"),
  rule(String.raw`:[a-zA-Z_]\w*`, "type"),
  rule(
    String.raw`\b(?:def|end|class|module|if|elsif|else|unless|case|when|while|until|for|in|do|begin|rescue|ensure|raise|return|yield|break|next|redo|retry|then|require|require_relative|include|extend|prepend|attr_reader|attr_writer|attr_accessor|self|nil|true|false|and|or|not|alias|super|new|lambda|proc)\b`,
    "keyword",
  ),
  rule(String.raw`@[a-zA-Z_]\w*|\$\w+`, "variable"),
  rule(String.raw`(?<![\w.])\d+(?:\.\d+)?\b`, "number"),
  rule(String.raw`\b[A-Z]\w*\b`, "type"),
  rule(String.raw`[A-Za-z_]\w*(?=\s*\()`, "function"),
]

const LUA_RULES: Rule[] = [
  rule(String.raw`--\[[\s\S]*?(?:\]\]|$)`, "comment"),
  rule(String.raw`--[^\n]*`, "comment"),
  rule(String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(String.raw`'(?:\\[\s\S]|[^'\\\n])*'?`, "string"),
  rule(
    String.raw`\b(?:local|function|end|if|then|else|elseif|for|while|do|repeat|until|break|return|and|or|not|nil|true|false|goto|in)\b`,
    "keyword",
  ),
  rule(String.raw`(?<![\w.])\d+(?:\.\d+)?\b`, "number"),
  rule(String.raw`[A-Za-z_]\w*(?=\s*\()`, "function"),
  rule(String.raw`[{}()[\];,.:]`, "punctuation"),
]

const DIFF_RULES: Rule[] = [
  rule(String.raw`^diff [^\n]*`, "keyword", "my"),
  rule(String.raw`^(?:index|---|\+\+\+|new file mode|deleted file mode|old mode|new mode|similarity|rename|copy) [^\n]*`, "comment", "my"),
  rule(String.raw`^@@[^\n]*`, "annotation", "my"),
  rule(String.raw`^\+[^\n]*`, "diff-add", "my"),
  rule(String.raw`^-[^-\n][^\n]*`, "diff-del", "my"),
  rule(String.raw`^\\[^\n]*`, "comment", "my"),
]

const MARKDOWN_RULES: Rule[] = [
  rule(String.raw`^#{1,6}[^\n]*`, "md-heading", "my"),
  rule(String.raw`^[ \t]*(?:[-*_] *){3,}$`, "operator", "my"),
  rule(String.raw`^>[^\n]*`, "comment", "my"),
  rule(String.raw`\x60[^\x60\n]+\x60`, "string"),
  rule(String.raw`\*\*[^\n]+?\*\*`, "md-bold"),
  rule(String.raw`(?<!\*)\*[^\n*]+\*(?!\*)`, "md-italic"),
  rule(String.raw`\[[^\]]*\]\([^)]*\)`, "md-link"),
  rule(String.raw`^[ \t]*(?:[-*+]|\d+\.)[ \t]`, "md-list", "my"),
]

const DOCKERFILE_RULES: Rule[] = [
  rule(String.raw`#[^\n]*`, "comment"),
  rule(
    String.raw`\b(?:FROM|RUN|CMD|LABEL|MAINTAINER|EXPOSE|ENV|ADD|COPY|ENTRYPOINT|VOLUME|USER|WORKDIR|ARG|ONBUILD|STOPSIGNAL|SHELL|HEALTHCHECK)\b`,
    "keyword",
    "iy",
  ),
  rule(String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`, "string"),
  rule(String.raw`'(?:[^'\n])*'?`, "string"),
  rule(String.raw`\$\{?[A-Za-z_]\w*\}?`, "variable"),
  rule(String.raw`(?<![\w.])\d+(?:\.\d+)?\b`, "number"),
]

const MAKEFILE_RULES: Rule[] = [
  rule(String.raw`#[^\n]*`, "comment"),
  rule(String.raw`^[A-Za-z_][\w.-]*(?=\s*:(?!=))`, "property", "my"),
  rule(String.raw`^[A-Za-z_][\w.-]*(?=\s*[?:]?=)`, "variable", "my"),
  rule(String.raw`\$\([A-Za-z_][\w.-]*\)`, "variable"),
  rule(String.raw`(?<![\w.])\d+\b`, "number"),
]

const LANGUAGE_RULES: Record<string, Rule[]> = {
  javascript: JS_RULES,
  typescript: JS_RULES,
  json: JSON_RULES,
  python: PYTHON_RULES,
  css: CSS_RULES,
  html: HTML_RULES,
  xml: HTML_RULES,
  shell: SHELL_RULES,
  powershell: SHELL_RULES,
  batch: SHELL_RULES,
  yaml: YAML_RULES,
  ini: INI_RULES,
  sql: SQL_RULES,
  graphql: GRAPHQL_RULES,
  cfamily: CFAMILY_RULES,
  ruby: RUBY_RULES,
  lua: LUA_RULES,
  diff: DIFF_RULES,
  markdown: MARKDOWN_RULES,
  dockerfile: DOCKERFILE_RULES,
  makefile: MAKEFILE_RULES,
  plain: [],
}

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript",
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  json: "json", jsonc: "json", json5: "json", map: "json", ipynb: "json",
  py: "python", pyi: "python", pyw: "python",
  css: "css", scss: "css", less: "css", sass: "css",
  html: "html", htm: "html", xml: "xml", vue: "html", svelte: "html", astro: "html", svg: "xml",
  sh: "shell", bash: "shell", zsh: "shell", fish: "shell",
  ps1: "powershell", psm1: "powershell", psd1: "powershell",
  bat: "batch", cmd: "batch",
  yml: "yaml", yaml: "yaml",
  toml: "ini", ini: "ini", cfg: "ini", conf: "ini", properties: "ini", env: "ini",
  editorconfig: "ini", npmrc: "ini",
  sql: "sql", psql: "sql", mysql: "sql", plsql: "sql",
  graphql: "graphql", gql: "graphql",
  proto: "cfamily", tf: "ini", tfvars: "ini", hcl: "ini",
  c: "cfamily", h: "cfamily", cc: "cfamily", cpp: "cfamily", cxx: "cfamily", hpp: "cfamily", hh: "cfamily",
  cs: "cfamily", java: "cfamily", kt: "cfamily", kts: "cfamily", go: "cfamily", rs: "cfamily",
  php: "cfamily", swift: "cfamily", scala: "cfamily", dart: "cfamily", nim: "cfamily", zig: "cfamily",
  m: "cfamily", mm: "cfamily", groovy: "cfamily", gradle: "cfamily",
  rb: "ruby", lua: "lua",
  diff: "diff", patch: "diff",
  md: "markdown", markdown: "markdown", mdown: "markdown", mkd: "markdown", mkdn: "markdown",
}

const LANGUAGE_BY_FILENAME: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
  gemfile: "makefile",
  rakefile: "makefile",
}

/** Llengua de ressaltat segons el nom del fitxer; "plain" si no en coneix cap. */
export function languageOf(value: string): string {
  const name = basenameOf(value).toLowerCase()
  const byName = LANGUAGE_BY_FILENAME[name]
  if (byName) return byName
  if (name.startsWith(".git")) return "plain"
  const dot = name.lastIndexOf(".")
  if (dot <= 0) return "plain"
  return LANGUAGE_BY_EXTENSION[name.slice(dot + 1)] ?? "plain"
}

/**
 * Tokenitza `text` amb les regles de `language`. Les regles són "sticky":
 * cada posició prova les regles en ordre i la primera que coincideix guanya.
 */
export function tokenize(text: string, language: string): Token[] {
  const rules = LANGUAGE_RULES[language] ?? LANGUAGE_RULES.plain!
  if (rules.length === 0) return []
  const tokens: Token[] = []
  let position = 0
  const length = text.length
  search: while (position < length) {
    for (const ruleItem of rules) {
      ruleItem.re.lastIndex = position
      const match = ruleItem.re.exec(text)
      if (match && match.index === position && match[0].length > 0) {
        tokens.push({ start: position, end: position + match[0].length, cls: ruleItem.cls })
        position += match[0].length
        continue search
      }
    }
    position += 1
  }
  return tokens
}

/** Segment de línia per renderitzar: text amb classe de token i/o marca de cerca. */
export interface RenderSegment {
  text: string
  cls?: string
  mark?: number
  /** Especificador d'import (ruta relativa) si el segment hi pertany. */
  link?: string
}

/** Rang d'un import cliclable dins del text absolut del fitxer. */
export interface ImportLink {
  start: number
  end: number
  spec: string
}

/**
 * Fusiona tokens i coincidències de cerca (coordenades absolutes) en segments
 * consecutius del rang [lineStart, lineEnd) del text.
 */
export function mergeLineSegments(
  text: string,
  lineStart: number,
  lineEnd: number,
  tokens: Token[],
  matches?: Array<{ start: number; end: number; index: number }>,
  links?: ImportLink[],
): RenderSegment[] {
  const cuts = new Set<number>([lineStart, lineEnd])
  const lineTokens: Array<{ start: number; end: number; cls: string }> = []

  let tokenIndex = 0
  while (tokenIndex < tokens.length && tokens[tokenIndex].end <= lineStart) tokenIndex += 1
  for (let index = tokenIndex; index < tokens.length && tokens[index].start < lineEnd; index += 1) {
    const token = tokens[index]
    const start = Math.max(token.start, lineStart)
    const end = Math.min(token.end, lineEnd)
    if (end > start) {
      lineTokens.push({ start, end, cls: token.cls })
      cuts.add(start)
      cuts.add(end)
    }
  }

  const lineMatches = (matches ?? []).filter((match) => match.start < lineEnd && match.end > lineStart)
  for (const match of lineMatches) {
    cuts.add(Math.max(match.start, lineStart))
    cuts.add(Math.min(match.end, lineEnd))
  }

  const lineLinks = (links ?? []).filter((link) => link.start < lineEnd && link.end > lineStart)
  for (const link of lineLinks) {
    cuts.add(Math.max(link.start, lineStart))
    cuts.add(Math.min(link.end, lineEnd))
  }

  const boundaries = [...cuts].sort((a, b) => a - b)
  const segments: RenderSegment[] = []
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index]
    const end = boundaries[index + 1]
    if (end <= start) continue
    const cls = lineTokens.find((token) => token.start <= start && token.end >= end)?.cls
    const match = lineMatches.find((item) => item.start <= start && item.end >= end)
    const link = lineLinks.find((item) => item.start <= start && item.end >= end)
    segments.push({ text: text.slice(start, end), cls, mark: match?.index, link: link?.spec })
  }
  return segments
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** HTML del text tokenitzat (escapat), per a blocs de codi de Markdown. */
export function tokensToHtml(text: string, tokens: Token[]): string {
  if (tokens.length === 0) return escapeHtml(text)
  let html = ""
  let position = 0
  for (const token of tokens) {
    if (token.start > position) html += escapeHtml(text.slice(position, token.start))
    html += `<span class="tok-${token.cls}">${escapeHtml(text.slice(token.start, token.end))}</span>`
    position = token.end
  }
  if (position < text.length) html += escapeHtml(text.slice(position))
  return html
}
