import { createSignal, onCleanup, onMount } from "solid-js"

const FOCUS_EVENT = "opencode-explorer:focus"
import { usePlugin, type SessionRef } from "@opencode/plugin/gui"
import { createPane, type PaneStore } from "./paneState.js"
import { Pane } from "./pane.js"
import { QuickView } from "./quickview.js"
import { opCopy, opDelete, opMkdir, opMove } from "./ops.js"
import { viewerTabId } from "./paths.js"
import { Explorer } from "../rpc.js"
import type { definition } from "./definition.js"
import type { FsEntry } from "../rpc.js"

const TYPE_AHEAD_MS = 500

/** Dual-pane file manager, Total Commander / Midnight Commander style. */
export function ManagerView(props: { session: SessionRef & { directory: string } }) {
  const ctx = usePlugin<typeof definition>()

  // The RPC client is typed per contract; keep a small dynamic helper for the pane store.
  const call = async (method: string, input: Record<string, unknown>): Promise<unknown> => {
    const client = ctx.client.rpc(Explorer) as unknown as Record<string, (input: unknown) => Promise<unknown>>
    return client[method](input)
  }

  const showHidden = () => ctx.stores.prefs.value.showHidden
  const left = createPane("left", { showHidden, rpc: (method, input) => call(method, input) as Promise<never> })
  const right = createPane("right", { showHidden, rpc: (method, input) => call(method, input) as Promise<never> })

  const [active, setActive] = createSignal<"left" | "right">("left")
  const [quickView, setQuickView] = createSignal(false)
  const [typeAhead, setTypeAhead] = createSignal("")
  let typeAheadTimer: ReturnType<typeof setTimeout> | undefined

  const current = (): PaneStore => (active() === "left" ? left : right)
  const other = (): PaneStore => (active() === "left" ? right : left)

  let container: HTMLDivElement | undefined

  const focus = () => container?.focus()

  onMount(() => {
    void left.load(props.session.directory)
    void right.load(props.session.directory)
    focus()
    window.addEventListener(FOCUS_EVENT, focus)
  })
  onCleanup(() => {
    clearTimeout(typeAheadTimer)
    window.removeEventListener(FOCUS_EVENT, focus)
  })

  const typeAheadPush = (char: string) => {
    clearTimeout(typeAheadTimer)
    const next = typeAhead() + char
    setTypeAhead(next)
    const list = current().entries()
    const from = (current().cursor() + 1) % Math.max(list.length, 1)
    for (let step = 0; step < list.length; step += 1) {
      const index = (from + step) % list.length
      const entry = list[index]
      if (entry && entry.name.toLowerCase().startsWith(next.toLowerCase())) {
        current().setCursor(index)
        break
      }
    }
    typeAheadTimer = setTimeout(() => setTypeAhead(""), TYPE_AHEAD_MS)
  }

  const openEntry = (entry: FsEntry) => {
    if (entry.type === "directory") {
      void current().cd(entry)
      return
    }
    ctx.layout.open(`${ctx.id}:${viewerTabId(entry.path)}`, props.session, {
      tab: "select",
      background: true,
    })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null
    const inFilter = target?.classList.contains("exp-filter")
    const store = current()

    if (inFilter) {
      if (event.key === "Escape") {
        event.preventDefault()
        if (store.filter()) store.setFilter("")
        else target?.blur()
      }
      return
    }

    const key = event.key
    const ctrl = event.ctrlKey || event.metaKey
    const alt = event.altKey

    // Pane switching.
    if (key === "Tab") {
      event.preventDefault()
      setActive(active() === "left" ? "right" : "left")
      return
    }

    // Cursor movement.
    if (key === "ArrowUp") {
      event.preventDefault()
      store.moveCursor(-1)
      return
    }
    if (key === "ArrowDown") {
      event.preventDefault()
      store.moveCursor(1)
      return
    }
    if (key === "PageUp") {
      event.preventDefault()
      store.pageUp()
      return
    }
    if (key === "PageDown") {
      event.preventDefault()
      store.pageDown()
      return
    }
    if (key === "Home" && !ctrl) {
      event.preventDefault()
      store.goTop()
      return
    }
    if (key === "End" && !ctrl) {
      event.preventDefault()
      store.goBottom()
      return
    }

    // Navigation.
    if (key === "Enter") {
      event.preventDefault()
      const entry = store.cursorEntry()
      if (entry) openEntry(entry)
      return
    }
    if (key === "Backspace") {
      event.preventDefault()
      store.up()
      return
    }
    if (alt && (key === "ArrowLeft" || key === "ArrowRight")) {
      event.preventDefault()
      if (key === "ArrowLeft") store.back()
      else store.forward()
      return
    }

    // Selection.
    if (key === " " || key === "Insert") {
      event.preventDefault()
      store.toggleSelect(store.cursor())
      store.moveCursor(1)
      return
    }
    if (ctrl && (key === "a" || key === "A")) {
      event.preventDefault()
      store.selectAll()
      return
    }
    if (key === "Escape") {
      event.preventDefault()
      if (store.filter()) store.setFilter("")
      else store.clearSelection()
      return
    }

    // File operations.
    if (key === "F5") {
      event.preventDefault()
      void opCopy({ ctx, active: store, other: other() })
      return
    }
    if (key === "F6") {
      event.preventDefault()
      void opMove({ ctx, active: store, other: other() })
      return
    }
    if (key === "F7") {
      event.preventDefault()
      void opMkdir({ ctx, active: store, other: other() })
      return
    }
    if (key === "F8" || key === "Delete") {
      event.preventDefault()
      void opDelete({ ctx, active: store, other: other() })
      return
    }
    if (key === "F3") {
      event.preventDefault()
      setQuickView((value) => !value)
      return
    }

    // Type-ahead by name.
    if (key.length === 1 && !ctrl && !alt) {
      typeAheadPush(key)
    }
  }

  return (
    <div class="exp-manager-wrap">
      <div
        ref={container}
        class="exp-manager"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onMouseDown={() => focus()}
      >
        <Pane store={left} active={active() === "left"} onActivate={() => setActive("left")} onOpenEntry={openEntry} />
        <Pane store={right} active={active() === "right"} onActivate={() => setActive("right")} onOpenEntry={openEntry} />
      </div>
      <QuickView entry={current().cursorEntry} open={quickView} />
    </div>
  )
}