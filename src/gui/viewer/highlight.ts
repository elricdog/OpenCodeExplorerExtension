/**
 * Compact line-based syntax highlighter: comments, strings, numbers and a
 * generic keyword set. Zero dependencies; good enough for the viewer's info
 * bar and keeps the single-file GUI bundle small.
 */

const TOKEN =
  /(\/\/[^\n]*|#[^\n]*|--[^\n]*|;[^\n]*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b)|(\b(?:if|else|for|while|do|switch|case|default|break|continue|return|function|func|fn|def|const|let|var|class|interface|type|enum|struct|impl|trait|pub|private|protected|public|static|final|abstract|virtual|override|new|delete|this|self|null|undefined|nil|none|true|false|async|await|yield|import|export|from|package|use|mod|try|catch|finally|throw|throws|extends|implements|instanceof|typeof|in|of|and|or|not|del|pass|raise|lambda|global|local|with|as|is|match|when|loop|repeat|until|begin|end|then|elif|elseif|endif|require|include|define|pragma|template|typename|concept|requires|operator|explicit|implicit|goto|sizeof|typedef|union|namespace|using|friend|inline|constexpr|volatile|extern|register|auto|move|ref|mut|chan|go|defer|select|map|range|make|panic|recover|init|deinit|guard)\b)/g

function escapeHtml(value: string): string {
  return value
    .split("&")
    .join("&amp;")
    .split("<")
    .join("&lt;")
    .split(">")
    .join("&gt;")
}

/** Highlights one line of source into safe HTML spans. */
export function highlightLine(line: string): string {
  let out = ""
  let last = 0
  TOKEN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN.exec(line)) !== null) {
    out += escapeHtml(line.slice(last, match.index))
    const [text, comment, str, num, keyword] = match
    const cls = comment ? "hl-comment" : str ? "hl-string" : num ? "hl-number" : keyword ? "hl-keyword" : ""
    out += cls ? `<span class="${cls}">${escapeHtml(text)}</span>` : escapeHtml(text)
    last = match.index + text.length
  }
  out += escapeHtml(line.slice(last))
  return out
}