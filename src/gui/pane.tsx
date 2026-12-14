import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import type { PaneStore } from "./paneState.js"
import { formatDate, formatSize } from "./paneState.js"
import { usePlugin } from "@opencode/plugin/gui"
import type { definition } from "./definition.js"
import type { PaneActions } from "./manager.js"
import { Explorer, type FsEntry } from "../rpc.js"
import { iconFor } from "./fileicon.js"

interface PaneProps {
  store: PaneStore
  active: boolean
  onActivate: () => void
  onOpenEntry: (entry: FsEntry) => void
  actions: PaneActions
}

/** Splits a name around the first case-insensitive filter match. */
function nameChunks(name: string, filter: string): { text: string; bold: boolean }[] {
  const text = filter.trim()
  if (!text) return [{ text: name, bold: false }]
  const index = name.toLowerCase().indexOf(text.toLowerCase())
  if (index < 0) return [{ text: name, bold: false }]
  return [
    { text: name.slice(0, index), bold: false },
    { text: name.slice(index, index + text.length), bold: true },
    { text: name.slice(index + text.length), bold: false },
  ].filter((chunk) => chunk.text !== "")
}

/** Total size of the pane's selection, from the loaded details. */
function selectedBytes(store: PaneStore): number {
  let total = 0
  for (const entry of store.selectedEntries()) total += store.details().get(entry.path)?.size ?? 0
  return total
}

/** Absolute-path segments of a path, for the breadcrumb bar. */
function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  const out: { name: string; path: string }[] = []
  let current = ""
  for (const part of parts) {
    current = current ? `${current}\\${part}` : part
    out.push({ name: part, path: current })
  }
  return out
}

/** Fixed row height, in px; the listing is virtualized with it. */
export const ROW_H = 20



/** True when the path is a zip/rar archive or lives inside one. */
const insideArchive = (value: string): boolean => /(^|[\\/])[^\\/]*\.(zip|rar)([\\/]|$)/i.test(value)

/** Attribute letters (d=dir, r=readonly, h=hidden) for the optional column. */
const attrOf = (entry: FsEntry, detail?: { readonly?: boolean }): string => {
  let out = ""
  if (entry.type === "directory") out += "d"
  if (detail?.readonly) out += "r"
  if (entry.hidden) out += "h"
  return out
}

/** One file pane: toolbar, path bar, TC-style listing and the quick filter. */
export function Pane(props: PaneProps) {
  const ctx = usePlugin<typeof definition>()
  const store = props.store
  const showAttrs = () => ctx.stores.prefs.value.showAttrs

  /** Asks for the archive password and stores it server-side (60 min session). */
  const askPassword = () => {
    const m = /^(.*\.(?:zip|rar))/i.exec(store.path())
    const archive = m ? m[1] : store.path()
    void ctx.dialogs
      .prompt({ title: ctx.t("archive.password"), placeholder: "" })
      .then((password) => {
        if (!password) return
        void ctx.client
          .rpc(Explorer)
          .setArchivePassword({ archive, password })
          .then(() => void store.load(store.path()))
          .catch(() => undefined)
      })
      .catch(() => undefined)
  }
  const [pathDraft, setPathDraft] = createSignal(store.path())
  const [historyOpen, setHistoryOpen] = createSignal(false)
  const [drives, setDrives] = createSignal<FsEntry[]>([])
  const [scrollTop, setScrollTop] = createSignal(0)
  const [viewportH, setViewportH] = createSignal(400)
  const [dragOver, setDragOver] = createSignal(false)
  let listEl: HTMLDivElement | undefined
  // Keep the cursor row visible when moving with the arrow keys.
  createEffect(() => {
    const el = listEl
    if (!el) return
    const rowTop = ROW_H + store.cursor() * ROW_H
    const top = el.scrollTop
    const view = el.clientHeight
    if (rowTop < top) el.scrollTop = rowTop
    else if (rowTop + ROW_H > top + view) el.scrollTop = rowTop + ROW_H - view
  })
  createEffect(() => setPathDraft(store.path()))

  // Virtualized window over the (possibly large) listing. The ".." row sits at
  // the top of the scroll content, so the entry window starts one row lower.
  const allEntries = () => store.entries()
  const effScroll = () => Math.max(0, scrollTop() - ROW_H)
  const firstVisible = () => Math.max(0, Math.floor(effScroll() / ROW_H) - 5)
  const lastVisible = () => Math.min(allEntries().length, Math.ceil((effScroll() + viewportH()) / ROW_H) + 5)
  const windowed = () => allEntries().slice(firstVisible(), lastVisible())
  const showUpRow = () => store.path() !== "" && store.parent() !== ""

  const onRowClick = (event: MouseEvent, index: number) => {
    props.onActivate()
    if (event.button === 1) {
      // Middle click copies the row path.
      event.preventDefault()
      const entry = store.entries()[index]
      if (entry) props.actions.copyPath(entry.path)
      return
    }
    // Alt ranges from the previous cursor, so it must run before setCursor.
    if (event.altKey) {
      store.rangeSelect(index)
      return
    }
    store.setCursor(index)
    if (event.ctrlKey) store.toggleSelect(index)
    else if (event.shiftKey) store.rangeSelect(index)
  }

  const onRowDblClick = (entry: FsEntry) => {
    props.onActivate()
    props.onOpenEntry(entry)
  }

  const button = (label: string, hint: string, icon: string, run: () => void, disabled = false, spin = false) => (
    <button
      type="button"
      title={hint ? `${ctx.t(label)} (${hint})` : ctx.t(label)}
      onClick={run}
      disabled={disabled}
      classList={{ "exp-spin": spin }}
    >
      {icon}
    </button>
  )

  return (
    <div
      class="exp-pane"
      classList={{ active: props.active }}
      onMouseDown={() => props.onActivate()}
      style={(() => {
        // Only emit the column-width vars once the user has resized; otherwise the
        // CSS defaults apply so header and rows share the same column model.
        const vars: Record<string, string> = {}
        if (store.nameWidth()) vars["--exp-col-name-w"] = `${store.nameWidth()}px`
        if (store.sizeWidth()) vars["--exp-col-size-w"] = `${store.sizeWidth()}px`
        return vars
      })()}
      onDblClick={(event) => {
        // Double click on empty space creates a folder (Total Commander F7).
        if ((event.target as HTMLElement).closest(".exp-row")) return
        props.actions.mkdir()
      }}
      data-side={store.side}
    >
      <div class="exp-pane-toolbar">
        {button("tool.mkdir", "F7", "➕", () => props.actions.mkdir())}
        {button("tool.copy", "F5", "⧉", () => props.actions.copy())}
        {button("tool.move", "F6", "✥", () => props.actions.move())}
        {button("tool.delete", "F8", "🗑", () => props.actions.remove(), store.selectedEntries().length === 0)}
        {button("tool.edit", "F4", "✎", () => props.actions.edit(), store.cursorEntry()?.type !== "file")}
        {button("tool.quickview", "F3", "👁", () => props.actions.quickView())}
        {button("tool.refresh", "", "↻", () => props.actions.refresh(), store.loading(), store.loading())}
        {button("tool.hidden", "—", "◐", () => props.actions.toggleHidden())}
        {button(
          "tool.tree",
          "",
          store.mode() === "tree" ? "🌲" : "☰",
          () => {
            ctx.stores.prefs.update((draft) => {
              draft.paneMode = { ...(draft.paneMode ?? {}), [store.side]: store.mode() === "tree" ? "flat" : "tree" }
            })
            void store.load(undefined, { history: false })
          },
        )}
      </div>
      <div class="exp-pane-bar">
        <button type="button" title={ctx.t("up")} onClick={() => store.up()} disabled={store.atDrives() && !store.parent()}>
          ↑
        </button>
        <button type="button" title={ctx.t("home")} onClick={() => store.goHome()}>
          ⌂
        </button>
        <button type="button" title={ctx.t("back")} onClick={() => store.back()} disabled={!store.canBack()}>
          ←
        </button>
        <button type="button" title={ctx.t("forward")} onClick={() => store.forward()} disabled={!store.canForward()}>
          →
        </button>
        <span class="exp-pane-path" title={store.path()}>
          <input
            class="exp-path-input"
            type="text"
            spellcheck={false}
            value={pathDraft()}
            onInput={(event) => setPathDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              // Keep the manager's global keys away from the path bar.
              event.stopPropagation()
              if (event.key === "Enter") {
                event.preventDefault()
                // Accept quoted paths and stray whitespace.
                const typed = pathDraft().trim().replace(/^"(.*)"$/, "$1")
                void store.load(typed)
              } else if (event.key === "Escape") {
                setPathDraft(store.path())
              }
            }}
            onBlur={() => setPathDraft(store.path())}
          />
          <button type="button" title={ctx.t("path.history")} onClick={() => setHistoryOpen((open) => !open)}>
            ▾
          </button>
          <Show when={historyOpen()}>
            <div class="exp-path-history">
              <For each={store.historyList()}>
                {(entry) => (
                  <span class="exp-path-history-row">
                    <button type="button" class="exp-path-history-item" onClick={() => { setHistoryOpen(false); void store.load(entry) }}>
                      {entry}
                    </button>
                    <button
                      type="button"
                      class="exp-path-history-del"
                      aria-label={ctx.t("history.remove")}
                      title={ctx.t("history.remove")}
                      onClick={(event) => {
                        event.stopPropagation()
                        store.removeHistory(entry)
                      }}
                    >
                      🗑
                    </button>
                  </span>
                )}
              </For>
            </div>
          </Show>
          <select
            class="exp-drive-select"
            title={ctx.t("drives")}
            onFocus={() => {
              void store.fetchDrives().then(setDrives).catch(() => setDrives([]))
            }}
            onChange={(event) => {
              const value = event.currentTarget.value
              if (value === "__unc__") {
                void ctx.dialogs
                  .prompt({ title: ctx.t("network.title"), placeholder: "\\\\server\\share" })
                  .then((unc) => {
                    if (unc) void store.load(unc)
                  })
                return
              }
              if (value) void store.load(value)
            }}
          >
            <option value="">💻</option>
            <option value="__unc__">🌐 {ctx.t("network")}</option>
            <For each={drives()}>
              {(drive) => (
                <option value={drive.path}>
                  {drive.name}
                </option>
              )}
            </For>
          </select>
          <Show when={insideArchive(store.path())}>
            <span class="exp-archive-badge" title={ctx.t("archive.inside")}>📦</span>
            <button type="button" title={ctx.t("archive.password")} onClick={() => askPassword()}>
              🔑
            </button>
          </Show>
        </span>
      </div>
      <div class="exp-pane-columns">
        <button type="button" class="exp-col-name" onClick={() => store.setSort("name")}>
          {ctx.t("column.name")} {store.sortColumn() === "name" ? (store.sortDirection() === 1 ? "▲" : "▼") : ""}
        </button>
        <span
          class="exp-col-resize"
          title={ctx.t("col.resize")}
          onMouseDown={(event) => {
            event.preventDefault()
            const startX = event.clientX
            const startWidth = store.nameWidth() ?? 200
            const onMove = (move: MouseEvent) => store.setNameWidth(startWidth + (move.clientX - startX))
            const onUp = () => {
              window.removeEventListener("mousemove", onMove)
              window.removeEventListener("mouseup", onUp)
            }
            window.addEventListener("mousemove", onMove)
            window.addEventListener("mouseup", onUp)
          }}
        />
        <button type="button" class="exp-col-size" onClick={() => store.setSort("size")}>
          {ctx.t("column.size")} {store.sortColumn() === "size" ? (store.sortDirection() === 1 ? "▲" : "▼") : ""}
        </button>
        <span
          class="exp-col-resize"
          title={ctx.t("col.resize")}
          onMouseDown={(event) => {
            event.preventDefault()
            const startX = event.clientX
            const startWidth = store.sizeWidth() ?? 108
            const onMove = (move: MouseEvent) => store.setSizeWidth(startWidth + (move.clientX - startX))
            const onUp = () => {
              window.removeEventListener("mousemove", onMove)
              window.removeEventListener("mouseup", onUp)
            }
            window.addEventListener("mousemove", onMove)
            window.addEventListener("mouseup", onUp)
          }}
        />
        <button type="button" class="exp-col-date" onClick={() => store.setSort("date")}>
          {ctx.t("column.date")} {store.sortColumn() === "date" ? (store.sortDirection() === 1 ? "▲" : "▼") : ""}
        </button>
        <Show when={showAttrs()}>
          <span class="exp-col-attr">{ctx.t("column.attr")}</span>
        </Show>
      </div>
      <div
        class="exp-pane-list"
        classList={{ "exp-drop-target": dragOver() }}
        role="listbox"
        ref={(node) => {
          listEl = node ?? undefined
          if (!node) return
          const measure = () => {
            const height = node.offsetHeight
            if (height > 0) setViewportH(height)
          }
          measure()
          requestAnimationFrame(measure)
          const observer = new ResizeObserver(measure)
          observer.observe(node)
          onCleanup(() => observer.disconnect())
        }}
        onScroll={(event) => {
          setScrollTop(event.currentTarget.scrollTop)
          setViewportH(event.currentTarget.offsetHeight)
        }}
        onDragOver={(event) => {
          event.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragOver(false)
          props.actions.dragDrop(event.ctrlKey || event.metaKey)
        }}
      >
        <Show when={store.loading()}>
          <div class="exp-pane-status">…</div>
        </Show>
        <Show when={store.error()}>
          <div class="exp-pane-status exp-pane-error">
            {store.error()}{" "}
            <button type="button" onClick={() => void store.load()}>
              ↻
            </button>
          </div>
        </Show>
        <Show when={showUpRow()}>
          <div
            class="exp-up-row dir"
            classList={{ cursor: store.upFocused() }}
            title={store.parent()}
            onClick={() => void store.up()}
            onDblClick={() => void store.up()}
          >
            <span class="exp-col-name">
              <span class="exp-row-icon">
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d={iconFor("..", "directory")} />
                </svg>
              </span>
              <span>..</span>
            </span>
            <span class="exp-col-size" />
            <span class="exp-col-date" />
          </div>
        </Show>
        <div style={{ height: `${firstVisible() * ROW_H}px` }} />
        <For each={windowed()}>
          {(entry, offset) => {
            const index = () => firstVisible() + offset()
            const detail = () => store.details().get(entry.path)
            return (
              <div
                class="exp-row"
                role="option"
                aria-selected={store.selected().has(entry.path)}
                aria-label={entry.path}
                classList={{
                  cursor: index() === store.cursor(),
                  selected: store.selected().has(entry.path),
                  dir: entry.type === "directory",
                }}
                draggable={true}
                onDragStart={() => {
                  const selected = store.selectedEntries()
                  props.actions.dragStart(selected.length > 0 ? selected.map((entry) => entry.path) : [entry.path])
                }}
                onClick={(event) => onRowClick(event, index())}
                onDblClick={() => onRowDblClick(entry)}
                onDrop={(event) => {
                  // Dropping on a row targets that folder (Total Commander).
                  event.stopPropagation()
                  event.preventDefault()
                  setDragOver(false)
                  const target =
                    entry.type === "directory"
                      ? entry.path
                      : entry.path.split(/[\\/]/).slice(0, -1).join("\\")
                  props.actions.dragDrop(event.ctrlKey || event.metaKey, target)
                }}
                title={entry.path}
              >
                <span class="exp-col-name" title={entry.name} style={{ "padding-left": `${(entry.depth ?? 0) * 12}px` }}>
                  <Show when={store.mode() === "tree" && entry.type === "directory"}>
                    <button
                      type="button"
                      class="exp-tree-toggle"
                      aria-label={store.collapsed().has(entry.path) ? "expand" : "collapse"}
                      onClick={(event) => {
                        event.stopPropagation()
                        store.toggleCollapse(entry.path)
                      }}
                    >
                      {store.collapsed().has(entry.path) ? "＋" : "－"}
                    </button>
                  </Show>
                  <span class="exp-row-icon">
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d={iconFor(entry.name, entry.type)} />
                    </svg>
                  </span>
                  <For each={nameChunks(entry.name, store.filter())}>
                    {(chunk) => (chunk.bold ? <b>{chunk.text}</b> : <span>{chunk.text}</span>)}
                  </For>
                  <Show when={store.gitStatusOf(entry.path)}>
                    {(status) => (
                      <span class={`exp-git-marker exp-git-${status()}`} title={status()}>
                        {status() === "modified" ? "M" : status() === "added" ? "A" : status() === "deleted" ? "D" : status() === "untracked" ? "U" : "R"}
                      </span>
                    )}
                  </Show>
                </span>
                <span class="exp-col-size" title={entry.type === "file" && detail() ? formatSize(detail()!.size) : ""}>
                  {entry.type === "file" && detail() ? formatSize(detail()!.size) : ""}
                </span>
                <span class="exp-col-date" title={detail() ? formatDate(detail()!.mtimeMs) : ""}>
                  {detail() ? formatDate(detail()!.mtimeMs) : ""}
                </span>
                <Show when={showAttrs()}>
                  <span class="exp-col-attr">{attrOf(entry, detail())}</span>
                </Show>
              </div>
            )
          }}
        </For>
        <div style={{ height: `${Math.max(0, allEntries().length - lastVisible()) * ROW_H}px` }} />
        <Show when={!store.loading() && !store.error() && store.entries().length === 0}>
          <div class="exp-pane-status">{ctx.t("empty")}</div>
        </Show>
      </div>
      <div class="exp-pane-footer">
        <input
          class="exp-filter"
          type="text"
          value={store.filter()}
          placeholder={ctx.t("filter.placeholder")}
          onInput={(event) => store.setFilter(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") store.rememberFilter(event.currentTarget.value)
          }}
        />
        <span class="exp-pane-count">
          <span class="exp-pane-sort" title={ctx.t("column.name")}>
            {store.sortColumn() === "name" ? ctx.t("column.name") : store.sortColumn() === "size" ? ctx.t("column.size") : ctx.t("column.date")}
            {store.sortDirection() === 1 ? "▲" : "▼"} ·{" "}
          </span>
          {store.filter().trim() ? `${store.entries().length} de ${store.visibleCount()}` : store.entries().length}
          <Show when={store.selected().size > 0}>
            {" · "}
            {store.selected().size} ✓ {formatSize(selectedBytes(store))}
          </Show>
          <Show when={store.disk()}>
            {(disk) => (
              <span class="exp-pane-free" title={ctx.t("pane.free.desc")}>
                {" · "}
                {formatSize(disk().free)} {ctx.t("pane.free")}
              </span>
            )}
          </Show>
          <Show when={store.truncated()}>
            <span class="exp-viewer-warn">
              {" · "}
              {ctx.t("search.truncated")}
            </span>
          </Show>
        </span>
      </div>
    </div>
  )
}
