import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { Portal } from "solid-js/web"

/** One entry of the context menu; `separator: true` renders a divider. */
export interface MenuEntry {
  label?: string
  hint?: string
  danger?: boolean
  disabled?: boolean
  separator?: boolean
  run?: () => void
  /** Nested entries rendered as a submenu on hover. */
  submenu?: MenuEntry[]
}

/**
 * Windows-style context menu: fixed-position list with keyboard navigation
 * (arrows, Enter, Escape), clamped to the viewport and closed by outside clicks.
 */
export function ContextMenu(props: { x: number; y: number; entries: () => MenuEntry[]; onClose: () => void }) {
  let root: HTMLDivElement | undefined
  const [cursor, setCursor] = createSignal(0)
  const [openSub, setOpenSub] = createSignal<number | undefined>(undefined)
  const [position, setPosition] = createSignal({ left: props.x, top: props.y })

  const items = () => props.entries().filter((entry) => !entry.separator)

  const move = (step: number) => {
    const list = items()
    if (list.length === 0) return
    setCursor((value) => (value + step + list.length) % list.length)
  }

  const activate = () => {
    const entry = items()[cursor()]
    if (!entry || entry.disabled) return
    props.onClose()
    entry.run?.()
  }

  createEffect(() => {
    setCursor(0)
  })

  createEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowDown") {
        event.preventDefault()
        move(1)
      } else if (event.key === "ArrowUp") {
        event.preventDefault()
        move(-1)
      } else if (event.key === "Enter") {
        event.preventDefault()
        activate()
      } else if (event.key === "Escape") {
        event.preventDefault()
        props.onClose()
      }
    }
    const onMouseDown = (event: MouseEvent) => {
      // Ignore the right button: the same gesture that opened the menu also
      // sends its mousedown right after the contextmenu event.
      if (event.button !== 0) return
      if (root && !root.contains(event.target as Node)) props.onClose()
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("mousedown", onMouseDown, true)
    onCleanup(() => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("mousedown", onMouseDown, true)
    })
  })

  // Clamp to the viewport once the menu has a size.
  createEffect(() => {
    const width = root?.offsetWidth ?? 220
    const height = root?.offsetHeight ?? 200
    const left = Math.min(props.x, window.innerWidth - width - 8)
    const top = Math.min(props.y, window.innerHeight - height - 8)
    setPosition({ left: Math.max(4, left), top: Math.max(4, top) })
  })

  return (
    <Portal>
      <div
        ref={root}
        class="exp-context-menu"
        style={{ left: `${position().left}px`, top: `${position().top}px` }}
        tabIndex={-1}
      >
      <For each={props.entries()}>
        {(entry, index) =>
          entry.separator ? (
            <div class="exp-context-separator" />
          ) : (
            <div
              class="exp-context-item"
              classList={{
                danger: entry.danger === true,
                disabled: entry.disabled === true,
                cursor: index() === cursor(),
                "has-sub": entry.submenu !== undefined,
              }}
              onMouseEnter={() => {
                setCursor(index())
                setOpenSub(entry.submenu ? index() : undefined)
              }}
              onClick={() => {
                if (entry.disabled) return
                if (entry.submenu) {
                  setOpenSub(index())
                  return
                }
                props.onClose()
                entry.run?.()
              }}
            >
              <span class="exp-context-label">{entry.label}</span>
              <Show when={entry.hint}>
                <span class="exp-context-hint">{entry.hint}</span>
              </Show>
              <Show when={entry.submenu}>
                <span class="exp-context-arrow">▸</span>
              </Show>
              <Show when={entry.submenu && openSub() === index()}>
                <div class="exp-context-menu exp-context-sub">
                  <For each={entry.submenu}>
                    {(sub) =>
                      sub.separator ? (
                        <div class="exp-context-separator" />
                      ) : (
                        <div
                          class="exp-context-item"
                          classList={{ disabled: sub.disabled === true }}
                          onClick={() => {
                            if (sub.disabled) return
                            props.onClose()
                            sub.run?.()
                          }}
                        >
                          <span class="exp-context-label">{sub.label}</span>
                          <Show when={sub.hint}>
                            <span class="exp-context-hint">{sub.hint}</span>
                          </Show>
                        </div>
                      )
                    }
                  </For>
                </div>
              </Show>
            </div>
          )
        }
        </For>
      </div>
    </Portal>
  )
}
