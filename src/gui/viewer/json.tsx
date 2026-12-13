import { For, Show, createMemo, createSignal, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadTextResult } from "../../rpc.js"
import type { definition } from "../definition.js"

/** JSON viewer: collapsible pretty-printed tree (invalid JSON falls back to raw). */
export function JsonViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [lines, setLines] = createSignal<string[]>([])
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [loading, setLoading] = createSignal(true)
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<number>>(new Set())
  const [invalid, setInvalid] = createSignal(false)
  const [query, setQuery] = createSignal("")

  const matchCount = (): number => {
    const text = query().trim().toLowerCase()
    if (!text) return 0
    return lines().filter((line) => line.toLowerCase().includes(text)).length
  }

  const collapseAll = () => {
    const open = new Set<number>()
    lines().forEach((line, index) => {
      const trimmed = line.trim()
      if (trimmed.endsWith("{") || trimmed.endsWith("[")) open.add(index)
    })
    setCollapsed(open)
  }
  const expandAll = () => setCollapsed(new Set<number>())

  onMount(async () => {
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult
      if (result.error) {
        setError(result.error)
        return
      }
      let text = result.text
      try {
        text = JSON.stringify(JSON.parse(result.text), null, 2)
        setInvalid(false)
      } catch {
        // Invalid JSON: show it raw with a warning.
        setInvalid(true)
      }
      setLines(text.split("\n"))
    } finally {
      setLoading(false)
    }
  })

  const toggle = (index: number) => {
    const next = new Set(collapsed())
    if (next.has(index)) next.delete(index)
    else next.add(index)
    setCollapsed(next)
  }

  /** JSON path ("a.b") per line, for copy-on-click. */
  const paths = createMemo(() => {
    const stack: string[] = []
    const out: (string | undefined)[] = []
    let depth = 0
    for (const line of lines()) {
      const trimmed = line.trim()
      const keyMatch = /^\s*"((?:[^"\\]|\\.)*)"\s*:/.exec(line)
      if (trimmed.startsWith("}") || trimmed.startsWith("]")) {
        depth = Math.max(0, depth - 1)
        out.push(undefined)
        continue
      }
      if (keyMatch) {
        stack[depth] = keyMatch[1]
        stack.length = depth + 1
        out.push(stack.slice(0, depth + 1).join("."))
        if (trimmed.endsWith("{") || trimmed.endsWith("[")) depth += 1
      } else {
        out.push(undefined)
      }
    }
    return out
  })

  /** Lines to render, skipping the bodies of collapsed nodes. */
  const visible = (): { line: string; index: number; depth: number; open: boolean }[] => {
    const all = lines()
    const out: { line: string; index: number; depth: number; open: boolean }[] = []
    let depth = 0
    let skipUntilDepth: number | undefined
    for (let index = 0; index < all.length; index += 1) {
      const line = all[index]
      const trimmed = line.trim()
      const opens = trimmed.endsWith("{") || trimmed.endsWith("[")
      const closes = trimmed.startsWith("}") || trimmed.startsWith("]")
      if (skipUntilDepth !== undefined) {
        // Still inside a collapsed node: track depth to know where it ends.
        if (opens) depth += 1
        if (closes) depth -= 1
        if (depth <= skipUntilDepth) skipUntilDepth = undefined
        continue
      }
      const isCollapsed = collapsed().has(index)
      out.push({ line, index, depth, open: opens })
      if (opens) {
        if (isCollapsed) skipUntilDepth = depth
        depth += 1
      } else if (closes) {
        depth -= 1
      }
    }
    return out
  }

  return (
    <div class="exp-viewer">
      <div class="exp-viewer-bar">
        <Show when={invalid()}>
          <span class="exp-viewer-warn">{ctx.t("json.invalid")}</span>
        </Show>
        <button type="button" title={ctx.t("json.collapseAll")} onClick={collapseAll}>
          ▾
        </button>
        <button type="button" title={ctx.t("json.expandAll")} onClick={expandAll}>
          ▸
        </button>
        <input
          class="exp-viewer-search"
          type="text"
          placeholder={ctx.t("viewer.search")}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <Show when={query().trim()}>
          <span class="exp-viewer-count">{matchCount()}</span>
        </Show>
      </div>
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <Show when={error()}>
        <div class="exp-viewer-status exp-viewer-warn">{error()}</div>
      </Show>
      <div class="exp-viewer-json">
        <For each={visible()}>
          {(item) => (
            <div
              class="exp-json-line"
              classList={{
                open: item.open,
                "exp-json-match": query().trim() !== "" && item.line.toLowerCase().includes(query().trim().toLowerCase()),
              }}
              style={{ "padding-left": `${item.depth * 12}px` }}
              onClick={() => {
                if (item.open) {
                  toggle(item.index)
                  return
                }
                const path = paths()[item.index]
                if (path) {
                  void navigator.clipboard
                    .writeText(path)
                    .then(() => ctx.toast.show({ title: ctx.t("edit.copied") }))
                    .catch(() => ctx.toast.show({ title: ctx.t("edit.copyFailed"), variant: "error" }))
                }
              }}
            >
              <Show when={item.open}>
                <span class="exp-json-toggle">{collapsed().has(item.index) ? "▸" : "▾"}</span>
              </Show>
              {item.line}
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
