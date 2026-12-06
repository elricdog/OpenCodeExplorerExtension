import { For, Show, createMemo } from "solid-js"
import { usePlugin, type FileNode, type SessionScreen } from "@opencode/plugin/gui"
import type { ChangeKind } from "@opencode/plugin/gui/review"
import { definition } from "./definition.js"

export interface TreeHandlers {
  onFileClick(path: string): void
  onDirectoryClick(path: string): void
  onRowContext(event: MouseEvent, node: FileNode): void
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"])

/** Icon name for a file or directory, by its name and kind. */
export function entryIconName(name: string, type: "file" | "directory"): "folder" | "photo" | "file-document" {
  if (type !== "file") return "folder"
  const dot = name.lastIndexOf(".")
  if (dot >= 0 && IMAGE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())) return "photo"
  return "file-document"
}

function fileIconName(node: FileNode): "folder" | "photo" | "file-document" {
  return entryIconName(node.name, node.type)
}

function kindClass(kind: ChangeKind | undefined): string {
  if (kind === "add") return "pt-add"
  if (kind === "del") return "pt-del"
  if (kind === "mix") return "pt-mix"
  return ""
}

export function DirNode(props: {
  screen: SessionScreen
  /** Workspace-relative directory; "" is the root. */
  path: string
  depth: number
  kinds?: () => ReadonlyMap<string, ChangeKind> | undefined
  handlers: TreeHandlers
}) {
  const ctx = usePlugin<typeof definition>()

  const entries = createMemo(() => {
    const list = props.screen.file.tree.list(props.path)
    return list
      .filter((node) => !node.ignored)
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === "directory" ? -1 : 1
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
      })
  })

  const isRoot = () => props.path === ""

  const expanded = () => {
    if (isRoot()) return true
    return props.screen.file.tree.state(props.path)?.expanded ?? false
  }

  const indent = () => `${(props.depth + 1) * 12}px`

  return (
    <div class="pt-tree" role={isRoot() ? undefined : "group"}>
      <For each={entries()}>
        {(node) => {
          const kind = () => props.kinds?.()?.get(node.path)
          const rowClass = () => `pt-row ${node.type === "directory" ? "pt-dir" : "pt-file"} ${kindClass(kind())}`

          return (
            <Show
              when={node.type === "directory"}
              fallback={
                <div
                  class={rowClass()}
                  style={{ "padding-left": indent() }}
                  onClick={() => props.handlers.onFileClick(node.path)}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    props.handlers.onRowContext(event, node)
                  }}
                  title={node.absolute}
                >
                  <span class="pt-chevron" />
                  <span class="pt-icon">
                    <ctx.ui.Icon name={fileIconName(node)} size="small" />
                  </span>
                  <span class="pt-name">{node.name}</span>
                </div>
              }
            >
              <div>
                <div
                  class={rowClass()}
                  style={{ "padding-left": indent() }}
                  onClick={() => props.handlers.onDirectoryClick(node.path)}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    props.handlers.onRowContext(event, node)
                  }}
                  title={node.absolute}
                >
                  <span class="pt-chevron">
                    <Show when={!isRoot()}>
                      <ctx.ui.Icon name={expanded() ? "chevron-down" : "chevron-right"} size="small" />
                    </Show>
                  </span>
                  <span class="pt-icon">
                    <ctx.ui.Icon name="folder" size="small" />
                  </span>
                  <span class="pt-name">{node.name}</span>
                </div>
                <Show when={expanded()}>
                  <DirNode
                    screen={props.screen}
                    path={node.path}
                    depth={props.depth + 1}
                    kinds={props.kinds}
                    handlers={props.handlers}
                  />
                </Show>
              </div>
            </Show>
          )
        }}
      </For>
      <Show when={entries().length === 0}>
        <div class="pt-empty">{ctx.t("tree.empty")}</div>
      </Show>
    </div>
  )
}
