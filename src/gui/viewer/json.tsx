import { For, Show, createEffect, createMemo, createSignal } from "solid-js"
import { usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { definition } from "../definition.js"
import { CodeViewer } from "./code.js"

const MAX_COLLAPSE_KEYS = 5000

interface PathSegment {
  key: string
  isIndex: boolean
}

/** Construeix una ruta JSONPath estil $.a.b[0]. */
function jsonPathOf(segments: PathSegment[]): string {
  let path = "$"
  for (const segment of segments) {
    if (segment.isIndex) path += `[${segment.key}]`
    else if (/^[A-Za-z_$][\w$]*$/.test(segment.key)) path += `.${segment.key}`
    else path += `["${segment.key.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`
  }
  return path
}

function containerEntries(value: unknown): Array<[string, unknown]> {
  if (Array.isArray(value)) return value.map((item, index) => [String(index), item] as [string, unknown])
  return Object.entries(value as Record<string, unknown>)
}

/** Claus de tots els nodes contenidor (per plegar-los de cop), amb un límit. */
function collectContainerKeys(value: unknown, prefix: string, out: string[]): void {
  if (out.length >= MAX_COLLAPSE_KEYS || value === null || typeof value !== "object") return
  for (const [key, child] of containerEntries(value)) {
    const childKey = `${prefix}/${key}`
    if (child !== null && typeof child === "object") out.push(childKey)
    collectContainerKeys(child, childKey, out)
  }
}

function primitiveClass(value: unknown): string {
  if (typeof value === "string") return "tok-string"
  if (typeof value === "number") return "tok-number"
  if (typeof value === "boolean") return "tok-keyword"
  return "tok-comment"
}

function primitiveText(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value)
  return String(value)
}

/** Visualitzador JSON: arbre plegable amb expandir/plegar tot i còpia; si no és vàlid, codi font. */
export function JsonViewer(props: { text: string; path: string; session: MountedSession }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const parsed = createMemo(() => {
    try {
      return { value: JSON.parse(props.text) as unknown, error: undefined as string | undefined }
    } catch (cause) {
      return { value: undefined as unknown, error: cause instanceof Error ? cause.message : String(cause) }
    }
  })

  const initialCollapsed = createMemo(() => {
    const result = parsed()
    if (result.error) return new Set<string>()
    const keys: string[] = []
    collectContainerKeys(result.value, "", keys)
    return new Set(keys)
  })

  const [collapsed, setCollapsed] = createSignal<Set<string>>(initialCollapsed())
  const [searchQuery, setSearchQuery] = createSignal("")

  createEffect(() => {
    props.text
    setCollapsed(initialCollapsed())
  })

  // Cerca a l'arbre: nodes coincidents (clau o valor) i ancestres a expandir.
  const searchInfo = createMemo(() => {
    const query = searchQuery().trim().toLowerCase()
    const result = parsed()
    if (query === "" || result.error !== undefined) return undefined
    const matched = new Set<string>()
    const expand = new Set<string>()
    let count = 0
    const walk = (value: unknown, pathKey: string, name: string | undefined): boolean => {
      const selfMatch =
        (name !== undefined && name.toLowerCase().includes(query)) ||
        ((value === null || typeof value !== "object") && primitiveText(value).toLowerCase().includes(query))
      if (value !== null && typeof value === "object") {
        let childMatch = false
        for (const [key, child] of containerEntries(value)) {
          if (walk(child, `${pathKey}/${key}`, key)) childMatch = true
        }
        if (childMatch) expand.add(pathKey)
        if (selfMatch) {
          matched.add(pathKey)
          count += 1
        }
        return childMatch || selfMatch
      }
      if (selfMatch) {
        matched.add(pathKey)
        count += 1
      }
      return selfMatch
    }
    walk(result.value, "", undefined)
    return { matched, expand, count }
  })

  const toggle = (key: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const expandAll = () => setCollapsed(new Set<string>())

  const collapseAll = () => {
    const result = parsed()
    if (result.error) return
    const keys: string[] = []
    collectContainerKeys(result.value, "", keys)
    setCollapsed(new Set(keys))
  }

  const copyJson = () => {
    const result = parsed()
    if (result.error) return
    void ctx.system.copy(JSON.stringify(result.value, null, 2)).then(() => {
      ctx.toast.show({ title: ctx.t("json.copied") })
    })
  }

  function JsonNode(nodeProps: { name?: string; value: unknown; pathKey: string; depth: number; segments: PathSegment[] }) {
    const value = nodeProps.value
    const isContainer = value !== null && typeof value === "object"
    const isArray = Array.isArray(value)
    const info = () => searchInfo()
    const isCollapsed = () => {
      const base = collapsed().has(nodeProps.pathKey)
      const current = info()
      if (!current) return base
      return current.expand.has(nodeProps.pathKey) ? false : base
    }
    const isHit = () => info()?.matched.has(nodeProps.pathKey) ?? false
    const keyLabel = nodeProps.name !== undefined ? `"${nodeProps.name}": ` : ""
    const indent = { "padding-left": `${nodeProps.depth * 14 + 6}px` }

    const copyPath = () => {
      void ctx.system.copy(jsonPathOf(nodeProps.segments)).then(() => {
        ctx.toast.show({ title: ctx.t("json.pathCopied"), description: jsonPathOf(nodeProps.segments) })
      })
    }

    return (
      <>
        <div class="pt-json-line" classList={{ "pt-json-hit": isHit() }} style={indent}>
          <Show
            when={isContainer}
            fallback={
              <>
                <span class="pt-json-key">{keyLabel}</span>
                <span class={primitiveClass(value)}>{primitiveText(value)}</span>
              </>
            }
          >
            <button class="pt-json-toggle" onClick={() => toggle(nodeProps.pathKey)}>
              {isCollapsed() ? "+" : "−"}
            </button>
            <span class="pt-json-key">{keyLabel}</span>
            <span class="pt-json-brace">{isArray ? "[" : "{"}</span>
            <Show when={isCollapsed()}>
              <span class="pt-json-summary">
                {isArray ? (value as unknown[]).length : Object.keys(value as object).length}
              </span>
              <span class="pt-json-brace">{isArray ? "]" : "}"}</span>
            </Show>
          </Show>
          <button class="pt-json-copy" title={ctx.t("json.copyPath")} onClick={copyPath}>
            <ui.Icon name="outline-copy" size="small" />
          </button>
        </div>
        <Show when={isContainer && !isCollapsed()}>
          <For each={containerEntries(value)}>
            {(entry) => (
              <JsonNode
                name={isArray ? undefined : entry[0]}
                value={entry[1]}
                pathKey={`${nodeProps.pathKey}/${entry[0]}`}
                depth={nodeProps.depth + 1}
                segments={[...nodeProps.segments, { key: entry[0], isIndex: isArray }]}
              />
            )}
          </For>
          <div class="pt-json-line" style={indent}>
            <span class="pt-json-brace">{isArray ? "]" : "}"}</span>
          </div>
        </Show>
      </>
    )
  }

  return (
    <div class="pt-json">
      <div class="pt-toolbar pt-toolbar-sub">
        <Show when={!parsed().error}>
          <ui.Tooltip value={ctx.t("json.expandAll")}>
            <ui.IconButton icon="expand" label={ctx.t("json.expandAll")} size="small" onClick={expandAll} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("json.collapseAll")}>
            <ui.IconButton icon="collapse" label={ctx.t("json.collapseAll")} size="small" onClick={collapseAll} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("json.copy")}>
            <ui.IconButton icon="copy" label={ctx.t("json.copy")} size="small" onClick={copyJson} />
          </ui.Tooltip>
          <input
            class="pt-find-input pt-json-search"
            type="text"
            placeholder={ctx.t("json.search")}
            value={searchQuery()}
            onInput={(event) => setSearchQuery((event.currentTarget as HTMLInputElement).value)}
            spellcheck={false}
          />
          <Show when={searchQuery().trim() !== ""}>
            <span class="pt-find-count">{searchInfo()?.count ?? 0}</span>
          </Show>
        </Show>
        <Show when={parsed().error}>
          <span class="pt-viewer-warning">
            {ctx.t("json.invalid")}: {parsed().error}
          </span>
        </Show>
      </div>
      <Show when={parsed().error}>
        <CodeViewer
          text={props.text}
          path={props.path}
          language="json"
          encoding="utf-8"
          size={props.text.length}
          truncated={false}
          session={props.session}
        />
      </Show>
      <Show when={!parsed().error}>
        <div class="pt-json-scroll">
          <JsonNode value={parsed().value} pathKey="" depth={0} segments={[]} />
        </div>
      </Show>
    </div>
  )
}
