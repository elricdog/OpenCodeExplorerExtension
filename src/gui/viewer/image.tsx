import { Show, createEffect, createSignal, onCleanup, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsListResult, FsReadBytesResult } from "../../rpc.js"
import type { definition } from "../definition.js"
import { IMAGE_EXTENSIONS, extensionOf } from "./kind.js"

const CHUNK = 256 * 1024
const MAX_BYTES = 16 * 1024 * 1024

/** Loads a whole file as a blob URL (chunked RPC reads). */
export async function loadBlobUrl(
  rpc: (input: { path: string; offset: number; maxBytes: number }) => Promise<
    { error?: string; size: number; end: number; data: string }
  >,
  path: string,
): Promise<{ url: string; size: number } | { error: string }> {
  const first = await rpc({ path, offset: 0, maxBytes: CHUNK })
  if (first.error) return { error: first.error }
  const chunks: Uint8Array[] = [base64ToBytes(first.data)]
  let loaded = first.end
  while (loaded < first.size && loaded < MAX_BYTES) {
    const next = await rpc({ path, offset: loaded, maxBytes: CHUNK })
    if (next.error) break
    chunks.push(base64ToBytes(next.data))
    loaded = next.end
  }
  const blob = new Blob(chunks as BlobPart[])
  return { url: URL.createObjectURL(blob), size: first.size }
}

export interface JpegExif {
  orientation?: number
  date?: string
}

/** Parses the TIFF block of a JPEG APP1 segment (orientation + date). */
function parseTiff(t: Uint8Array): JpegExif | undefined {
  if (t.length < 8) return undefined
  const little = t[0] === 0x49 && t[1] === 0x49
  const read16 = (o: number) => (little ? t[o] | (t[o + 1] << 8) : (t[o] << 8) | t[o + 1])
  const read32 = (o: number) =>
    little ? t[o] | (t[o + 1] << 8) | (t[o + 2] << 16) | (t[o + 3] << 24) : (t[o] << 24) | (t[o + 1] << 16) | (t[o + 2] << 8) | t[o + 3]
  if (read16(2) !== 42) return undefined
  const ifd0 = read32(4)
  const count = read16(ifd0)
  const out: JpegExif = {}
  for (let e = 0; e < count; e++) {
    const entry = ifd0 + 2 + e * 12
    if (entry + 12 > t.length) break
    const tag = read16(entry)
    if (tag === 0x0112) out.orientation = read16(entry + 8)
    else if (tag === 0x0132) {
      const off = read32(entry + 8)
      let s = ""
      for (let k = 0; k < 19 && off + k < t.length; k++) {
        const c = t[off + k]
        if (c === 0) break
        s += String.fromCharCode(c)
      }
      if (s) out.date = s
    }
  }
  return out.orientation !== undefined || out.date !== undefined ? out : undefined
}

/** Extracts basic EXIF (orientation, date) from JPEG bytes; undefined otherwise. */
export function parseJpegExif(bytes: Uint8Array): JpegExif | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined
  let i = 2
  while (i + 4 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1
      continue
    }
    const marker = bytes[i + 1]
    if (marker === 0xd9 || marker === 0xda) break
    const length = (bytes[i + 2] << 8) | bytes[i + 3]
    if (marker === 0xe1) {
      const seg = bytes.subarray(i + 4, Math.min(i + 2 + length, bytes.length))
      if (seg.length > 6 && seg[0] === 0x45 && seg[1] === 0x78 && seg[2] === 0x69 && seg[3] === 0x66 && seg[4] === 0 && seg[5] === 0) {
        return parseTiff(seg.subarray(6))
      }
    }
    i += 2 + length
  }
  return undefined
}

export function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Image viewer with fit/100% zoom, wheel zoom and drag panning. */
export function ImageViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [url, setUrl] = createSignal<string | undefined>(undefined)
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [zoom, setZoom] = createSignal<"fit" | "full">("fit")
  const [scale, setScale] = createSignal(1)
  const [offset, setOffset] = createSignal({ x: 0, y: 0 })
  const [rotation, setRotation] = createSignal(0)
  const [flipH, setFlipH] = createSignal(false)
  const [flipV, setFlipV] = createSignal(false)
  const [slideshow, setSlideshow] = createSignal(false)
  const [dimensions, setDimensions] = createSignal("")
  let objectUrl: string | undefined
  let drag: { x: number; y: number; ox: number; oy: number } | undefined

  const onWheel = (event: WheelEvent) => {
    event.preventDefault()
    setScale((value) => Math.min(8, Math.max(0.2, value * (event.deltaY < 0 ? 1.15 : 0.87))))
  }

  const onDown = (event: MouseEvent) => {
    if (zoom() !== "full") return
    drag = { x: event.clientX, y: event.clientY, ox: offset().x, oy: offset().y }
    const onMove = (move: MouseEvent) => {
      if (!drag) return
      setOffset({ x: drag.ox + (move.clientX - drag.x), y: drag.oy + (move.clientY - drag.y) })
    }
    const onUp = () => {
      drag = undefined
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
    }
    window.addEventListener("mousemove", onMove)
    window.addEventListener("mouseup", onUp)
  }

  const [currentPath, setCurrentPath] = createSignal(props.path)
  const [siblings, setSiblings] = createSignal<string[]>([])
  const [pos, setPos] = createSignal(0)

  const [exif, setExif] = createSignal("")

  const reload = async (path: string) => {
    const rpc = (input: { path: string; offset: number; maxBytes: number }) =>
      ctx.client.rpc(Explorer).fsReadBytes(input) as Promise<FsReadBytesResult>
    const result = await loadBlobUrl(rpc, path)
    if ("error" in result) setError(result.error)
    else {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      objectUrl = result.url
      setUrl(result.url)
    }
    // Basic EXIF for JPEG files (orientation + date).
    try {
      const head = await rpc({ path, offset: 0, maxBytes: 128 * 1024 })
      const parsed = head.error ? undefined : parseJpegExif(base64ToBytes(head.data))
      setExif(
        parsed
          ? [parsed.orientation !== undefined ? `orient ${parsed.orientation}` : "", parsed.date ?? ""].filter(Boolean).join(" · ")
          : "",
      )
    } catch {
      setExif("")
    }
  }

  createEffect(() => {
    // Reset the view whenever the shown image changes.
    setScale(1)
    setOffset({ x: 0, y: 0 })
    setRotation(0)
    setFlipH(false)
    setFlipV(false)
    void reload(currentPath())
  })

  // Slideshow: auto-advance through the folder's images.
  createEffect(() => {
    if (!slideshow()) return
    const timer = setInterval(() => step(1), 3000)
    onCleanup(() => clearInterval(timer))
  })

  onMount(async () => {
    const dir = props.path.split(/[\\/]/).slice(0, -1).join("\\")
    try {
      const result = (await ctx.client.rpc(Explorer).fsList({ path: dir })) as FsListResult
      const images = result.entries
        .filter((entry) => entry.type === "file" && IMAGE_EXTENSIONS.has(extensionOf(entry.path)))
        .map((entry) => entry.path)
      setSiblings(images)
      setPos(Math.max(0, images.indexOf(props.path)))
    } catch {
      // No sibling list: the viewer still shows the single image.
    }
  })

  /** Jumps to the previous/next image of the same folder. */
  const step = (delta: number) => {
    const list = siblings()
    if (list.length === 0) return
    const next = (pos() + delta + list.length) % list.length
    setPos(next)
    setCurrentPath(list[next])
  }

  /** Copies the current image to the clipboard. */
  const copyImage = async () => {
    const current = url()
    if (!current) return
    try {
      const blob = await (await fetch(current)).blob()
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])
      ctx.toast.show({ title: ctx.t("viewer.copyImage") })
    } catch {
      ctx.toast.show({ title: ctx.t("edit.copyFailed"), variant: "error" })
    }
  }

  /** Keyboard shortcuts while the image area is focused. */
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") step(-1)
    else if (event.key === "ArrowRight") step(1)
    else if (event.key === "+" || event.key === "=") { setZoom("full"); setScale((value) => Math.min(8, value * 1.25)) }
    else if (event.key === "-") { setZoom("full"); setScale((value) => Math.max(0.2, value * 0.8)) }
    else if (event.key === "r" || event.key === "R") setRotation((value) => (value + 90) % 360)
    else if (event.key === "f" || event.key === "F") setFlipH((value) => !value)
    else if (event.key === "v" || event.key === "V") setFlipV((value) => !value)
    else if (event.key === " ") { event.preventDefault(); setSlideshow((value) => !value) }
  }

  onCleanup(() => {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  })

  return (
    <div class="exp-viewer">
      <div class="exp-viewer-bar">
        <button type="button" aria-label={ctx.t("viewer.prevImage")} title={ctx.t("viewer.prevImage")} disabled={siblings().length === 0} onClick={() => step(-1)}>
          ‹
        </button>
        <span class="exp-viewer-count">
          {siblings().length > 0 ? `${pos() + 1}/${siblings().length}` : ""}
        </span>
        <button type="button" aria-label={ctx.t("viewer.nextImage")} title={ctx.t("viewer.nextImage")} disabled={siblings().length === 0} onClick={() => step(1)}>
          ›
        </button>
        <button type="button" onClick={() => setZoom(zoom() === "fit" ? "full" : "fit")}>
          {zoom() === "fit" ? "100%" : ctx.t("viewer.fit")}
        </button>
        <button type="button" title={ctx.t("viewer.zoomReset")} onClick={() => { setScale(1); setOffset({ x: 0, y: 0 }) }}>
          1:1
        </button>
        <button type="button" title={ctx.t("image.rotate")} onClick={() => setRotation((value) => (value + 90) % 360)}>
          ⟳
        </button>
        <button type="button" title={ctx.t("viewer.flipH")} classList={{ active: flipH() }} onClick={() => setFlipH((value) => !value)}>
          ⇋
        </button>
        <button type="button" title={ctx.t("viewer.flipV")} classList={{ active: flipV() }} onClick={() => setFlipV((value) => !value)}>
          ⇅
        </button>
        <button type="button" title={ctx.t("viewer.slideshow")} classList={{ active: slideshow() }} onClick={() => setSlideshow((value) => !value)}>
          {slideshow() ? "⏸" : "▶"}
        </button>
        <button type="button" title={ctx.t("viewer.copyImage")} onClick={() => void copyImage()}>
          ⧉
        </button>
        <button type="button" title={ctx.t("menu.shellOpen")} onClick={() => void ctx.client.rpc(Explorer).shellOpen({ path: currentPath() })}>
          ↗
        </button>
        <button
          type="button"
          title="zoom -"
          onClick={() => {
            setZoom("full")
            setScale((value) => Math.max(0.2, value * 0.8))
          }}
        >
          −
        </button>
        <button
          type="button"
          title="zoom +"
          onClick={() => {
            setZoom("full")
            setScale((value) => Math.min(8, value * 1.25))
          }}
        >
          +
        </button>
        <span class="exp-viewer-count">{dimensions()}</span>
        <span class="exp-viewer-count">{exif()}</span>
        <span class="exp-viewer-count">{Math.round(scale() * 100)}%</span>
      </div>
      <Show when={error()}>
        <div class="exp-viewer-status exp-viewer-warn">{error()}</div>
      </Show>
      <Show when={url()}>
        <div
          class="exp-viewer-image"
          classList={{ full: zoom() === "full" }}
          tabIndex={0}
          onWheel={onWheel}
          onMouseDown={onDown}
          onKeyDown={onKey}
          onDblClick={() => setZoom(zoom() === "fit" ? "full" : "fit")}
        >
          <img
            src={url()}
            alt={props.path}
            onLoad={(event) => {
              const img = event.currentTarget
              setDimensions(`${img.naturalWidth}×${img.naturalHeight}`)
            }}
            style={{
              transform: `translate(${offset().x}px, ${offset().y}px) scale(${(zoom() === "full" ? scale() : 1) * (flipH() ? -1 : 1)}, ${(zoom() === "full" ? scale() : 1) * (flipV() ? -1 : 1)}) rotate(${rotation()}deg)`,
            }}
          />
        </div>
      </Show>
    </div>
  )
}