import { createHighlighterCore, type HighlighterCore } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"
import javascript from "shiki/langs/javascript.mjs"
import typescript from "shiki/langs/typescript.mjs"
import tsx from "shiki/langs/tsx.mjs"
import jsx from "shiki/langs/jsx.mjs"
import json from "shiki/langs/json.mjs"
import css from "shiki/langs/css.mjs"
import scss from "shiki/langs/scss.mjs"
import html from "shiki/langs/html.mjs"
import markdown from "shiki/langs/markdown.mjs"
import python from "shiki/langs/python.mjs"
import ruby from "shiki/langs/ruby.mjs"
import go from "shiki/langs/go.mjs"
import rust from "shiki/langs/rust.mjs"
import java from "shiki/langs/java.mjs"
import c from "shiki/langs/c.mjs"
import cpp from "shiki/langs/cpp.mjs"
import csharp from "shiki/langs/csharp.mjs"
import php from "shiki/langs/php.mjs"
import bash from "shiki/langs/bash.mjs"
import powershell from "shiki/langs/powershell.mjs"
import sql from "shiki/langs/sql.mjs"
import yaml from "shiki/langs/yaml.mjs"
import toml from "shiki/langs/toml.mjs"
import diff from "shiki/langs/diff.mjs"
import vitesseDark from "shiki/themes/vitesse-dark.mjs"
import vitesseLight from "shiki/themes/vitesse-light.mjs"
import { extensionOf } from "./kind.js"

/** Extension → Shiki language id; undefined falls back to the custom tokenizer. */
const LANG_BY_EXTENSION: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  json: "json",
  jsonc: "json",
  json5: "json",
  css: "css",
  scss: "scss",
  less: "css",
  html: "html",
  htm: "html",
  xml: "html",
  svg: "html",
  vue: "html",
  svelte: "html",
  astro: "html",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "java",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  cc: "cpp",
  cs: "csharp",
  php: "php",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  bat: "powershell",
  cmd: "powershell",
  sql: "sql",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  ini: "toml",
  cfg: "toml",
  conf: "toml",
  diff: "diff",
  patch: "diff",
}

const LANG_MODULES: Record<string, unknown> = {
  javascript,
  typescript,
  tsx,
  jsx,
  json,
  css,
  scss,
  html,
  markdown,
  python,
  ruby,
  go,
  rust,
  java,
  c,
  cpp,
  csharp,
  php,
  bash,
  powershell,
  sql,
  yaml,
  toml,
  diff,
}

/** Shiki language id for a path, or undefined when the extension is unknown. */
export function shikiLangOf(path: string): string | undefined {
  return LANG_BY_EXTENSION[extensionOf(path)]
}

let highlighterPromise: Promise<HighlighterCore> | undefined

/** Lazily builds the Shiki highlighter (JavaScript regex engine, no wasm). */
export function shikiHighlighter(): Promise<HighlighterCore> {
  highlighterPromise ??= createHighlighterCore({
    engine: createJavaScriptRegexEngine(),
    langs: Object.values(LANG_MODULES) as never,
    themes: [vitesseDark, vitesseLight] as never,
  })
  return highlighterPromise
}

/** Highlights one line; resolves undefined when Shiki cannot (unknown language). */
export async function shikiLine(line: string, lang: string | undefined, dark: boolean): Promise<string | undefined> {
  if (!lang || !LANG_MODULES[lang]) return undefined
  const highlighter = await shikiHighlighter()
  const full = highlighter.codeToHtml(line, {
    lang,
    theme: dark ? "vitesse-dark" : "vitesse-light",
  })
  // Keep only the token spans: drop the <pre>/<code> wrappers.
  return full
    .replace(/^<pre[^>]*>/, "")
    .replace(/<\/pre>$/, "")
    .replace(/^<code>/, "")
    .replace(/<\/code>$/, "")
}
