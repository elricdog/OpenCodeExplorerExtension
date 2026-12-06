import { For, Show, createMemo } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { definition } from "../definition.js"

export interface DiffViewState {
  loading: boolean
  error?: string
  text: string
  untracked: boolean
  truncated: boolean
}

interface DiffLine {
  kind: "meta" | "hunk" | "context" | "add" | "del"
  text: string
  oldLine?: number
  newLine?: number
}

interface SplitRow {
  kind: "meta" | "hunk" | "context" | "change"
  left?: { num?: number; text: string }
  right?: { num?: number; text: string }
}

/** Analitza un diff unificat en línies tipades amb numeració de línia. */
function parseUnifiedDiff(text: string): DiffLine[] {
  const out: DiffLine[] = []
  let oldLine = 0
  let newLine = 0
  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw
    if (line.startsWith("@@")) {
      const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
      if (match) {
        oldLine = Number(match[1])
        newLine = Number(match[2])
      }
      out.push({ kind: "hunk", text: line })
    } else if (line.startsWith("+")) {
      out.push({ kind: "add", text: line.slice(1), newLine })
      newLine += 1
    } else if (line.startsWith("-")) {
      out.push({ kind: "del", text: line.slice(1), oldLine })
      oldLine += 1
    } else if (
      line.startsWith("diff ") ||
      line.startsWith("index ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ") ||
      line.startsWith("new file") ||
      line.startsWith("deleted file") ||
      line.startsWith("old mode") ||
      line.startsWith("new mode") ||
      line.startsWith("similarity ") ||
      line.startsWith("rename ")
    ) {
      out.push({ kind: "meta", text: line })
    } else {
      out.push({
        kind: "context",
        text: line.startsWith(" ") ? line.slice(1) : line,
        oldLine,
        newLine,
      })
      oldLine += 1
      newLine += 1
    }
  }
  return out
}

/** Agrupa les línies del diff en files per a la vista dividida. */
function toSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line.kind === "meta" || line.kind === "hunk") {
      rows.push({ kind: line.kind, left: { text: line.text } })
      index += 1
      continue
    }
    if (line.kind === "context") {
      rows.push({
        kind: "context",
        left: { num: line.oldLine, text: line.text },
        right: { num: line.newLine, text: line.text },
      })
      index += 1
      continue
    }
    // Ratxa de supressions/addicions: aparella les línies per posició.
    const dels: DiffLine[] = []
    const adds: DiffLine[] = []
    while (index < lines.length && (lines[index].kind === "del" || lines[index].kind === "add")) {
      if (lines[index].kind === "del") dels.push(lines[index])
      else adds.push(lines[index])
      index += 1
    }
    const count = Math.max(dels.length, adds.length)
    for (let offset = 0; offset < count; offset += 1) {
      const removed = dels[offset]
      const added = adds[offset]
      rows.push({
        kind: "change",
        left: removed ? { num: removed.oldLine, text: removed.text } : undefined,
        right: added ? { num: added.newLine, text: added.text } : undefined,
      })
    }
  }
  return rows
}

/** Visor de diff unificat o dividit d'un fitxer. */
export function DiffView(props: {
  mode: "unified" | "split"
  state: DiffViewState
  base?: string
  /** Etiqueta de la base quan no és un commit (p. ex. el nom del fitxer comparat). */
  baseText?: string
  onToggleMode: () => void
  onRetry: () => void
}) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const parsed = createMemo(() => parseUnifiedDiff(props.state.text))
  const splitRows = createMemo(() => toSplitRows(parsed()))
  const baseLabel = () => props.baseText ?? (props.base ? props.base.slice(0, 7) : "HEAD")

  return (
    <div class="pt-diff">
      <div class="pt-toolbar pt-toolbar-sub">
        <span class="pt-diff-base" title={props.baseText ?? props.base ?? "HEAD"}>
          <ui.Icon name="branch" size="small" />
          {ctx.t("diff.base", { base: baseLabel() })}
        </span>
        <Show when={props.state.untracked}>
          <span class="pt-diff-untracked">{ctx.t("viewer.diffUntracked")}</span>
        </Show>
        <span class="pt-gap" />
        <ui.Tooltip value={ctx.t("viewer.diffUnified")}>
          <ui.IconButton
            icon="unified"
            label={ctx.t("viewer.diffUnified")}
            pressed={props.mode === "unified"}
            onClick={() => {
              if (props.mode !== "unified") props.onToggleMode()
            }}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("viewer.diffSplit")}>
          <ui.IconButton
            icon="split"
            label={ctx.t("viewer.diffSplit")}
            pressed={props.mode === "split"}
            onClick={() => {
              if (props.mode !== "split") props.onToggleMode()
            }}
          />
        </ui.Tooltip>
      </div>
      <Show when={props.state.loading}>
        <div class="pt-loading">
          <ui.Loader size="large" />
        </div>
      </Show>
      <Show when={!props.state.loading && props.state.error}>
        <div class="pt-viewer-error">
          <span>{props.state.error || ctx.t("viewer.diffLoadError")}</span>
          <ui.Button size="small" onClick={props.onRetry}>
            {ctx.t("viewer.retry")}
          </ui.Button>
        </div>
      </Show>
      <Show when={!props.state.loading && !props.state.error && parsed().length === 0}>
        <div class="pt-empty">{ctx.t("viewer.diffEmpty", { base: baseLabel() })}</div>
      </Show>
      <Show when={!props.state.loading && !props.state.error && parsed().length > 0}>
        <div class="pt-diff-scroll">
          <Show
            when={props.mode === "split"}
            fallback={
              <For each={parsed()}>
                {(line) => (
                  <div class="pt-diff-row" classList={{ [`pt-diff-${line.kind}`]: true }}>
                    <span class="pt-diff-num">{line.oldLine ?? ""}</span>
                    <span class="pt-diff-num">{line.newLine ?? ""}</span>
                    <span class="pt-diff-sign">
                      {line.kind === "add" ? "+" : line.kind === "del" ? "−" : line.kind === "context" ? " " : ""}
                    </span>
                    <span class="pt-diff-text">{line.text}</span>
                  </div>
                )}
              </For>
            }
          >
            <For each={splitRows()}>
              {(row) => (
                <div class="pt-diff-row pt-diff-split" classList={{ [`pt-diff-${row.kind}`]: true }}>
                  <span
                    class="pt-diff-half pt-diff-half-left"
                    classList={{
                      "pt-diff-cell-del": row.kind === "change" && row.left !== undefined,
                      "pt-diff-cell-empty": row.kind === "change" && row.left === undefined,
                    }}
                  >
                    <span class="pt-diff-num">{row.left?.num ?? ""}</span>
                    <span class="pt-diff-text">{row.left?.text ?? ""}</span>
                  </span>
                  <span
                    class="pt-diff-half pt-diff-half-right"
                    classList={{
                      "pt-diff-cell-add": row.kind === "change" && row.right !== undefined,
                      "pt-diff-cell-empty": row.kind === "change" && row.right === undefined,
                    }}
                  >
                    <span class="pt-diff-num">{row.right?.num ?? ""}</span>
                    <span class="pt-diff-text">{row.right?.text ?? ""}</span>
                  </span>
                </div>
              )}
            </For>
          </Show>
        </div>
        <Show when={props.state.truncated}>
          <div class="pt-diff-truncated">{ctx.t("code.truncated")}</div>
        </Show>
      </Show>
    </div>
  )
}
