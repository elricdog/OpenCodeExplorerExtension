import { For, Show, createMemo, createSignal, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { formatBytes } from "../opener.js"
import { definition } from "../definition.js"
import { detectMagic, entropyOf } from "./kind.js"
import { base64ToBytes, toolsRpc } from "./load.js"
import { parseBinaryStructure } from "./structure.js"

const CHUNK_BYTES = 256 * 1024
const MAX_TOTAL_BYTES = 4 * 1024 * 1024
const ROW_BYTES = 16
const ROW_CAP_STEP = 2000
const STRING_MIN = 4
const STRING_LIMIT = 2000
const MATCH_LIMIT = 500

interface HexRow {
  offset: number
  hex: string
  ascii: string
}

interface StringEntry {
  offset: number
  text: string
}

export function BinaryViewer(props: { path: string; size: number; mtimeMs?: number }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const rpc = toolsRpc(ctx.client)

  const [bytes, setBytes] = createSignal<Uint8Array | undefined>()
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<string | undefined>()
  const [mode, setMode] = createSignal<"hex" | "strings" | "structure">("hex")
  const [rowCap, setRowCap] = createSignal(ROW_CAP_STEP)
  const [findOpen, setFindOpen] = createSignal(false)
  const [findQuery, setFindQuery] = createSignal("")
  const [findIndex, setFindIndex] = createSignal(0)

  let scrollRef: HTMLDivElement | undefined
  let findInputRef: HTMLInputElement | undefined

  const loadMore = async () => {
    const current = bytes()
    const start = current?.length ?? 0
    const limit = Math.min(props.size, MAX_TOTAL_BYTES)
    if (start >= limit) return
    setLoading(true)
    setError(undefined)
    try {
      const result = await rpc.fsReadBytes({
        path: props.path,
        offset: start,
        maxBytes: Math.min(CHUNK_BYTES, limit - start),
      })
      if (result.error) {
        setError(result.error)
        return
      }
      const chunk = base64ToBytes(result.data)
      if (!current) {
        setBytes(chunk)
      } else {
        const merged = new Uint8Array(current.length + chunk.length)
        merged.set(current)
        merged.set(chunk, current.length)
        setBytes(merged)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void loadMore()
  })

  const loaded = createMemo(() => bytes()?.length ?? 0)
  const canLoadMore = createMemo(() => loaded() < Math.min(props.size, MAX_TOTAL_BYTES))

  const rowCount = createMemo(() => (bytes() ? Math.ceil(loaded() / ROW_BYTES) : 0))

  const visibleRows = createMemo(() => {
    const data = bytes()
    if (!data) return []
    const total = Math.min(rowCount(), rowCap())
    const result: HexRow[] = []
    for (let row = 0; row < total; row += 1) {
      const start = row * ROW_BYTES
      const slice = data.subarray(start, Math.min(start + ROW_BYTES, data.length))
      let hex = ""
      let ascii = ""
      for (let index = 0; index < ROW_BYTES; index += 1) {
        if (index < slice.length) {
          const value = slice[index]
          hex += value.toString(16).padStart(2, "0")
          hex += index === 7 ? "  " : index < slice.length - 1 ? " " : ""
          ascii += value >= 0x20 && value <= 0x7e ? String.fromCharCode(value) : "·"
        } else {
          hex += index < ROW_BYTES - 1 ? "   " : ""
          ascii += " "
        }
      }
      result.push({ offset: start, hex, ascii })
    }
    return result
  })

  const strings = createMemo(() => {
    const data = bytes()
    if (!data) return []
    const result: StringEntry[] = []
    let runStart = -1
    for (let index = 0; index < data.length && result.length < STRING_LIMIT; index += 1) {
      const value = data[index]
      if (value >= 0x20 && value <= 0x7e) {
        if (runStart < 0) runStart = index
        continue
      }
      if (runStart >= 0) {
        if (index - runStart >= STRING_MIN) {
          result.push({ offset: runStart, text: String.fromCharCode(...data.subarray(runStart, index)) })
        }
        runStart = -1
      }
    }
    if (runStart >= 0 && data.length - runStart >= STRING_MIN && result.length < STRING_LIMIT) {
      result.push({ offset: runStart, text: String.fromCharCode(...data.subarray(runStart)) })
    }
    return result
  })

  const findMatches = createMemo(() => {
    const query = findQuery()
    const data = bytes()
    if (!findOpen() || query === "" || !data) return []
    const needle = new TextEncoder().encode(query)
    if (needle.length === 0 || needle.length > data.length) return []
    const result: number[] = []
    search: for (let index = 0; index <= data.length - needle.length && result.length < MATCH_LIMIT; index += 1) {
      for (let offset = 0; offset < needle.length; offset += 1) {
        if (data[index + offset] !== needle[offset]) continue search
      }
      result.push(index)
    }
    return result
  })

  const findCount = createMemo(() => {
    const list = findMatches()
    if (list.length === 0) return ctx.t("bin.noMatches")
    return `${Math.min(findIndex() + 1, list.length)}/${list.length}`
  })

  const jumpToMatch = (delta: number) => {
    if (mode() === "structure") return
    const list = findMatches()
    if (list.length === 0) return
    const next = (findIndex() + delta + list.length) % list.length
    setFindIndex(next)
    const offset = list[next]
    if (mode() === "hex") {
      const row = Math.floor(offset / ROW_BYTES)
      if (row >= rowCap()) setRowCap(Math.ceil((row + 1) / ROW_CAP_STEP) * ROW_CAP_STEP)
      queueMicrotask(() => {
        scrollRef?.querySelector(`[data-row="${row}"]`)?.scrollIntoView({ block: "center" })
      })
    } else {
      const entryIndex = strings().findIndex(
        (entry) => offset >= entry.offset && offset < entry.offset + entry.text.length,
      )
      if (entryIndex >= 0) {
        queueMicrotask(() => {
          scrollRef?.querySelector(`[data-string="${entryIndex}"]`)?.scrollIntoView({ block: "center" })
        })
      }
    }
  }

  const onFindKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault()
      jumpToMatch(event.shiftKey ? -1 : 1)
    } else if (event.key === "Escape") {
      setFindOpen(false)
    }
  }

  const magic = createMemo(() => {
    const data = bytes()
    if (!data) return undefined
    return detectMagic(data.subarray(0, Math.min(data.length, 32)))
  })

  const structureAvailable = createMemo(() => magic() === "PNG" || magic() === "ELF")

  const structure = createMemo(() => {
    const data = bytes()
    if (!data || !structureAvailable()) return undefined
    return parseBinaryStructure(data, magic(), props.size)
  })

  const entropy = createMemo(() => {
    const data = bytes()
    if (!data) return undefined
    return entropyOf(data.subarray(0, Math.min(data.length, 65536)))
  })

  const entropyLabel = createMemo(() => {
    const value = entropy()
    if (value === undefined) return ""
    const level = value >= 7.5 ? ctx.t("bin.entropyHigh") : value >= 4 ? ctx.t("bin.entropyMedium") : ctx.t("bin.entropyLow")
    return `${value.toFixed(2)} · ${level}`
  })

  const modified = createMemo(() => {
    if (!props.mtimeMs) return ""
    return new Date(props.mtimeMs).toLocaleString(ctx.locale.locale())
  })

  return (
    <div class="pt-binary">
      <div class="pt-toolbar pt-toolbar-sub">
        <ui.Tooltip value={ctx.t("bin.hex")}>
          <ui.IconButton icon="code-lines" label={ctx.t("bin.hex")} pressed={mode() === "hex"} onClick={() => setMode("hex")} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("bin.strings")}>
          <ui.IconButton icon="outline-text" label={ctx.t("bin.strings")} pressed={mode() === "strings"} onClick={() => setMode("strings")} />
        </ui.Tooltip>
        <Show when={structureAvailable()}>
          <ui.Tooltip value={ctx.t("bin.structure")}>
            <ui.IconButton
              icon="cube"
              label={ctx.t("bin.structure")}
              pressed={mode() === "structure"}
              onClick={() => setMode("structure")}
            />
          </ui.Tooltip>
        </Show>
        <span class="pt-gap" />
        <ui.Tooltip value={ctx.t("bin.find")}>
          <ui.IconButton
            icon="magnifying-glass"
            label={ctx.t("bin.find")}
            pressed={findOpen()}
            onClick={() => setFindOpen((v) => !v)}
          />
        </ui.Tooltip>
        <Show when={canLoadMore()}>
          <ui.Tooltip value={ctx.t("bin.loadMore")}>
            <ui.IconButton
              icon="download"
              label={ctx.t("bin.loadMore")}
              disabled={loading()}
              onClick={() => void loadMore()}
            />
          </ui.Tooltip>
        </Show>
        <span class="pt-gap" />
        <span class="pt-viewer-meta">
          {formatBytes(loaded(), ctx.locale.locale())}
          {canLoadMore() ? ` / ${formatBytes(props.size, ctx.locale.locale())}` : ""}
        </span>
      </div>
      <Show when={findOpen()}>
        <div class="pt-find">
          <input
            ref={findInputRef}
            class="pt-find-input"
            type="text"
            placeholder={ctx.t("bin.findPlaceholder")}
            value={findQuery()}
            onInput={(event) => {
              setFindQuery((event.currentTarget as HTMLInputElement).value)
              setFindIndex(0)
            }}
            onKeyDown={onFindKeyDown}
            spellcheck={false}
          />
          <span class="pt-find-count">{findCount()}</span>
          <ui.Tooltip value={ctx.t("code.previous")}>
            <ui.IconButton icon="outline-arrow-left" label={ctx.t("code.previous")} onClick={() => jumpToMatch(-1)} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("code.next")}>
            <ui.IconButton icon="outline-arrow-right" label={ctx.t("code.next")} onClick={() => jumpToMatch(1)} />
          </ui.Tooltip>
          <ui.Tooltip value={ctx.t("code.closeFind")}>
            <ui.IconButton icon="xmark-small" label={ctx.t("code.closeFind")} onClick={() => setFindOpen(false)} />
          </ui.Tooltip>
        </div>
      </Show>
      <Show when={error()}>
        <div class="pt-viewer-error">{error()}</div>
      </Show>
      <Show when={mode() === "structure"}>
        <div class="pt-structure" ref={scrollRef}>
          <div class="pt-structure-header">
            <For each={structure()?.header ?? []}>
              {(item) => <span class="pt-viewer-meta">{item}</span>}
            </For>
          </div>
          <Show when={structure()?.partial}>
            <div class="pt-note">{ctx.t("bin.structurePartial")}</div>
          </Show>
          <table class="pt-structure-table">
            <tbody>
              <For each={structure()?.entries ?? []}>
                {(entry) => (
                  <tr classList={{ "pt-structure-emphasis": !!entry.emphasis }}>
                    <td class="pt-structure-offset">{entry.offset.toString(16).padStart(8, "0")}</td>
                    <td class="pt-structure-label" title={entry.label}>
                      {entry.label}
                    </td>
                    <td class="pt-structure-detail" title={entry.detail}>
                      {entry.detail}
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
          <Show when={(structure()?.entries.length ?? 0) === 0}>
            <div class="pt-empty">{ctx.t("bin.structureNone")}</div>
          </Show>
        </div>
      </Show>
      <Show when={mode() !== "structure"}>
        <div class="pt-hex-scroll" ref={scrollRef}>
          <Show
            when={mode() === "hex"}
            fallback={
              <For each={strings()}>
                {(entry, index) => (
                  <div class="pt-hex-row" data-string={index()}>
                    <span class="pt-hex-offset">{entry.offset.toString(16).padStart(8, "0")}</span>
                    <span class="pt-hex-ascii">{entry.text}</span>
                  </div>
                )}
              </For>
            }
          >
            <For each={visibleRows()}>
              {(row, index) => (
                <div class="pt-hex-row" data-row={index()}>
                  <span class="pt-hex-offset">{row.offset.toString(16).padStart(8, "0")}</span>
                  <span class="pt-hex-bytes">{row.hex}</span>
                  <span class="pt-hex-ascii">{row.ascii}</span>
                </div>
              )}
            </For>
            <Show when={rowCount() > rowCap()}>
              <button class="pt-code-more" onClick={() => setRowCap((cap) => cap + ROW_CAP_STEP)}>
                {ctx.t("bin.moreRows")}
              </button>
            </Show>
          </Show>
        </div>
      </Show>
      <div class="pt-viewer-info">
        <Show when={magic()}>
          <span>{ctx.t("bin.type")}: {magic()}</span>
          <span class="pt-viewer-dot">·</span>
        </Show>
        <span>{formatBytes(props.size, ctx.locale.locale())}</span>
        <Show when={modified()}>
          <span class="pt-viewer-dot">·</span>
          <span>{modified()}</span>
        </Show>
        <Show when={entropyLabel()}>
          <span class="pt-viewer-dot">·</span>
          <span>{ctx.t("bin.entropy")}: {entropyLabel()}</span>
        </Show>
        <Show when={loaded() < props.size}>
          <span class="pt-viewer-dot">·</span>
          <span class="pt-viewer-warning">{ctx.t("bin.partial")}</span>
        </Show>
      </div>
    </div>
  )
}
