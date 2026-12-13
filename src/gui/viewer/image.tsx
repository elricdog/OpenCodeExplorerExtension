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
  }

  createEffect(() => {
    void reload(currentPath())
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
        <span class="exp-viewer-count">{dimensions()}</span>
        <span class="exp-viewer-count">{Math.round(scale() * 100)}%</span>
      </div>
      <Show when={error()}>
        <div class="exp-viewer-status exp-viewer-warn">{error()}</div>
      </Show>
      <Show when={url()}>
        <div
          class="exp-viewer-image"
          classList={{ full: zoom() === "full" }}
          onWheel={onWheel}
          onMouseDown={onDown}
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
              transform: `translate(${offset().x}px, ${offset().y}px) scale(${zoom() === "full" ? scale() : 1}) rotate(${rotation()}deg)`,
            }}
          />
        </div>
      </Show>
    </div>
  )
}