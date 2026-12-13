import { For, Show, createSignal, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadBytesResult } from "../../rpc.js"
import type { definition } from "../definition.js"
import { base64ToBytes } from "./image.js"

const MAX_BYTES = 64 * 1024
const CONFLICT = "conflict"

interface HexRow {
  offset: number
  bytes: number[]
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunk = 8192
  for (let start = 0; start < bytes.length; start += chunk) {
    binary += String.fromCharCode(...bytes.subarray(start, start + chunk))
  }
  return btoa(binary)
}

/** Binary viewer: hex dump with an ASCII pane and an inline byte editor. */
export function HexViewer(props: { path: string; edit?: boolean }) {
  const ctx = usePlugin<typeof definition>()
  const [bytes, setBytes] = createSignal<Uint8Array>(new Uint8Array(0))
  const [size, setSize] = createSignal(0)
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [loading, setLoading] = createSignal(true)
  const [editing, setEditing] = createSignal(props.edit === true)
  const [dirty, setDirty] = createSignal(false)
  const [baseMtime, setBaseMtime] = createSignal(0)
  const [selOffset, setSelOffset] = createSignal(0)
  const [selValue, setSelValue] = createSignal("")
  const [saving, setSaving] = createSignal(false)
  const [needle, setNeedle] = createSignal("")
  const [found, setFound] = createSignal<number | undefined>(undefined)
  const [gotoText, setGotoText] = createSignal("")
  const [base, setBase] = createSignal<"hex" | "dec">("hex")
  const [loadingMore, setLoadingMore] = createSignal(false)
  const [scrollTop, setScrollTop] = createSignal(0)
  let scrollRef: HTMLDivElement | undefined

  const HEX_ROW_H = 18
  const HEX_VIEWPORT = 600

  /** Streams the next chunk when the view scrolls past what is loaded. */
  const loadMore = async () => {
    if (loadingMore()) return
    const offset = bytes().length
    if (offset >= size() || size() === 0) return
    setLoadingMore(true)
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadBytes({
        path: props.path,
        offset,
        maxBytes: MAX_BYTES,
      })) as FsReadBytesResult
      if (!result.error && result.end > offset) {
        const more = base64ToBytes(result.data)
        setBytes((prev) => {
          const next = new Uint8Array(prev.length + more.length)
          next.set(prev)
          next.set(more, prev.length)
          return next
        })
      }
    } finally {
      setLoadingMore(false)
    }
  }

  const gotoOffset = () => {
    const offset = Number.parseInt(gotoText(), 10)
    if (!Number.isFinite(offset)) return
    const clamped = Math.min(Math.max(offset, 0), Math.max(bytes().length - 1, 0))
    selectByte(clamped)
    scrollRef?.scrollTo({ top: Math.max(0, (clamped >> 4) * 18 - 80) })
  }

  const load = async () => {
    setLoading(true)
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadBytes({
        path: props.path,
        offset: 0,
        maxBytes: MAX_BYTES,
      })) as FsReadBytesResult
      if (result.error) {
        setError(result.error)
        return
      }
      setSize(result.size)
      const data = base64ToBytes(result.data)
      setBytes(data)
      const stat = (await ctx.client.rpc(Explorer).fsStat({ path: props.path })) as { mtimeMs: number }
      setBaseMtime(stat.mtimeMs ?? 0)
      setDirty(false)
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void load()
  })

  const rows = (): HexRow[] => {
    const data = bytes()
    const dump: HexRow[] = []
    for (let offset = 0; offset < data.length; offset += 16) {
      dump.push({ offset, bytes: Array.from(data.subarray(offset, Math.min(offset + 16, data.length))) })
    }
    return dump
  }

  // Virtualized window over the dump rows.
  const hexFirst = () => Math.max(0, Math.floor(scrollTop() / HEX_ROW_H) - 3)
  const hexWindow = () => {
    const all = rows()
    const last = Math.min(all.length, Math.ceil((scrollTop() + HEX_VIEWPORT) / HEX_ROW_H) + 3)
    return all.slice(hexFirst(), last)
  }
  const hexLast = () => {
    const all = rows()
    return Math.min(all.length, Math.ceil((scrollTop() + HEX_VIEWPORT) / HEX_ROW_H) + 3)
  }

  const selectByte = (offset: number) => {
    setSelOffset(offset)
    setSelValue(bytes()[offset]?.toString(16).padStart(2, "0") ?? "")
  }

  /** Finds the needle (hex string) in the buffer and jumps to it. */
  const searchBytes = () => {
    const hex = needle().trim().replace(/[^0-9a-fA-F]/g, "")
    if (hex.length === 0) {
      setFound(undefined)
      return
    }
    const data = bytes()
    const pattern = new Uint8Array(Math.floor(hex.length / 2))
    for (let index = 0; index < pattern.length; index += 1) pattern[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
    outer: for (let offset = 0; offset + pattern.length <= data.length; offset += 1) {
      for (let byte = 0; byte < pattern.length; byte += 1) {
        if (data[offset + byte] !== pattern[byte]) continue outer
      }
      setFound(offset)
      selectByte(offset)
      scrollRef?.scrollTo({ top: Math.max(0, (offset >> 4) * 18 - 80) })
      return
    }
    setFound(undefined)
  }

  const applyByte = () => {
    const value = Number.parseInt(selValue(), 16)
    if (!Number.isFinite(value) || value < 0 || value > 255) return
    const next = bytes().slice()
    next[selOffset()] = value
    setBytes(next)
    setDirty(true)
  }

  const save = async () => {
    if (saving()) return
    setSaving(true)
    try {
      const attempt = async (expectedMtimeMs?: number) =>
        (await ctx.client.rpc(Explorer).fsWriteBytes({
          path: props.path,
          offset: 0,
          data: bytesToBase64(bytes()),
          expectedMtimeMs,
        })) as { ok: boolean; error?: string }
      let outcome = await attempt(baseMtime())
      if (!outcome.ok && outcome.error === CONFLICT) {
        const overwrite = await ctx.dialogs.confirm({
          title: ctx.t("edit.conflict.title"),
          description: ctx.t("edit.conflict.desc"),
          confirm: ctx.t("edit.conflict.overwrite"),
          danger: true,
        })
        if (!overwrite) return
        outcome = await attempt(undefined)
      }
      if (!outcome.ok) {
        ctx.toast.show({ title: outcome.error ?? "", variant: "error" })
        return
      }
      setDirty(false)
      await load()
      ctx.toast.show({ title: ctx.t("edit.saved") })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div class="exp-viewer">
      <div class="exp-viewer-bar">
        <span>{size()} B</span>
        <Show when={editing()}>
          <span class="exp-viewer-edit-badge">{dirty() ? ctx.t("edit.dirty") : ctx.t("edit.editing")}</span>
        </Show>
        <Show when={error()}>
          <span class="exp-viewer-warn">{error()}</span>
        </Show>
        <span class="exp-viewer-actions">
          <input
            class="exp-hex-goto"
            type="text"
            placeholder={ctx.t("hex.goto")}
            value={gotoText()}
            onInput={(event) => setGotoText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") gotoOffset()
            }}
          />
          <button type="button" title={ctx.t("hex.base")} onClick={() => setBase(base() === "hex" ? "dec" : "hex")}>
            {base() === "hex" ? "hex" : "dec"}
          </button>
          <input
            class="exp-hex-search"
            type="text"
            placeholder={ctx.t("hex.search")}
            value={needle()}
            onInput={(event) => setNeedle(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") searchBytes()
            }}
          />
          <button type="button" title={ctx.t("hex.search")} onClick={searchBytes}>
            ⌕
          </button>
          <button
            type="button"
            title={ctx.t("viewer.copy")}
            onClick={() => {
              const text = rows()
                .map((row) => `${row.offset.toString(16).padStart(8, "0")}  ${row.bytes.map((b) => b.toString(16).padStart(2, "0")).join(" ")}`)
                .join("\n")
              void navigator.clipboard
                .writeText(text)
                .then(() => ctx.toast.show({ title: ctx.t("edit.copied") }))
                .catch(() => ctx.toast.show({ title: ctx.t("edit.copyFailed"), variant: "error" }))
            }}
          >
            ⧉
          </button>
          <Show when={needle() && found === undefined}>
            <span class="exp-viewer-warn">{ctx.t("hex.notFound")}</span>
          </Show>
          <Show when={editing()}>
            <input
              class="exp-hex-offset-input"
              type="text"
              value={selOffset().toString(16)}
              readonly
              title={ctx.t("hex.offset")}
            />
            <input
              class="exp-hex-value-input"
              type="text"
              value={selValue()}
              placeholder="00"
              onInput={(event) => setSelValue(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") applyByte()
              }}
            />
            <button type="button" title={ctx.t("hex.apply")} onClick={applyByte}>
              ✓
            </button>
            <button type="button" title={`${ctx.t("edit.save")}`} disabled={!dirty() || saving()} onClick={() => void save()}>
              💾
            </button>
            <button type="button" title={ctx.t("edit.revert")} onClick={() => void load()}>
              ↩
            </button>
          </Show>
          <Show when={!editing()}>
            <button type="button" title={`${ctx.t("edit.edit")} (F4)`} disabled={loading() || !!error()} onClick={() => setEditing(true)}>
              ✎
            </button>
          </Show>
        </span>
      </div>
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <div
        ref={scrollRef}
        class="exp-viewer-hex"
        onScroll={(event) => {
          setScrollTop(event.currentTarget.scrollTop)
          if (bytes().length < size()) void loadMore()
        }}
      >
        <div style={{ height: `${hexFirst() * HEX_ROW_H}px` }} />
        <For each={hexWindow()}>
          {(row) => (
            <div class="exp-hex-row">
              <span class="exp-hex-offset">
                {base() === "hex" ? row.offset.toString(16).padStart(8, "0") : String(row.offset).padStart(String(bytes().length).length, " ")}
              </span>
              <span class="exp-hex-bytes">
                <For each={row.bytes}>
                  {(byte, index) => {
                    const offset = row.offset + index()
                    return (
                      <span
                        class="exp-hex-byte"
                        classList={{ selected: editing() && offset === selOffset() }}
                        onClick={() => selectByte(offset)}
                      >
                        {byte.toString(16).padStart(2, "0")}
                      </span>
                    )
                  }}
                </For>
              </span>
              <span class="exp-hex-ascii">
                <For each={row.bytes}>
                  {(byte, index) => (
                    <span
                      class="exp-hex-ascii-byte"
                      classList={{ selected: row.offset + index() === selOffset() }}
                      onClick={() => selectByte(row.offset + index())}
                    >
                      {byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : "."}
                    </span>
                  )}
                </For>
              </span>
            </div>
          )}
        </For>
        <div style={{ height: `${Math.max(0, rows().length - hexLast()) * HEX_ROW_H}px` }} />
      </div>
    </div>
  )
}
