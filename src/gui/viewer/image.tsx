import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { formatBytes } from "../opener.js"
import { definition } from "../definition.js"
import { parseImageMetadata, type ImageMetadata } from "./metadata.js"

interface Pixel {
  x: number
  y: number
  r: number
  g: number
  b: number
  a: number
}

const MIN_ZOOM = 0.02
const MAX_ZOOM = 64

function hex2(value: number): string {
  return value.toString(16).padStart(2, "0")
}

function pixelHex(pixel: Pixel): string {
  return `#${hex2(pixel.r)}${hex2(pixel.g)}${hex2(pixel.b)}`
}

export function ImageViewer(props: { url: string; name: string; size: number; mime: string }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  let stageRef: HTMLDivElement | undefined
  let canvasRef: HTMLCanvasElement | undefined

  const [dims, setDims] = createSignal<{ width: number; height: number } | undefined>()
  const [size, setSize] = createSignal({ width: 0, height: 0 })
  const [zoom, setZoom] = createSignal(1)
  const [panX, setPanX] = createSignal(0)
  const [panY, setPanY] = createSignal(0)
  const [rotation, setRotation] = createSignal(0)
  const [flipH, setFlipH] = createSignal(false)
  const [flipV, setFlipV] = createSignal(false)
  const [brightness, setBrightness] = createSignal(100)
  const [contrast, setContrast] = createSignal(100)
  const [saturation, setSaturation] = createSignal(100)
  const [grayscale, setGrayscale] = createSignal(false)
  const [invert, setInvert] = createSignal(false)
  const [smooth, setSmooth] = createSignal(true)
  const [background, setBackground] = createSignal<"checker" | "dark" | "light">("checker")
  const [grid, setGrid] = createSignal(false)
  const [showOptions, setShowOptions] = createSignal(false)
  const [pixel, setPixel] = createSignal<Pixel | undefined>()
  const [panning, setPanning] = createSignal(false)
  const [loadFailed, setLoadFailed] = createSignal(false)
  const [showMeta, setShowMeta] = createSignal(false)
  const [metaState, setMetaState] = createSignal<{
    loading: boolean
    error?: string
    result?: ImageMetadata
  }>({ loading: false })

  // Les metadades es llegeixen del blob URL en obrir el panell (una sola vegada).
  let metaLoaded = false
  const toggleMeta = async () => {
    const next = !showMeta()
    setShowMeta(next)
    if (!next || metaLoaded) return
    metaLoaded = true
    setMetaState({ loading: true })
    try {
      const response = await fetch(props.url)
      const buffer = await response.arrayBuffer()
      const result = parseImageMetadata(new Uint8Array(buffer), props.mime)
      setMetaState({ loading: false, result })
    } catch (cause) {
      setMetaState({ loading: false, error: cause instanceof Error ? cause.message : String(cause) })
    }
  }

  // Grups d'entrades en ordre d'aparició.
  const metaGroups = createMemo(() => {
    const result = metaState().result
    if (!result) return []
    const groups: Array<{ name: string; entries: ImageMetadata["entries"] }> = []
    const byName = new Map<string, ImageMetadata["entries"]>()
    for (const entry of result.entries) {
      let list = byName.get(entry.group)
      if (!list) {
        list = []
        byName.set(entry.group, list)
        groups.push({ name: entry.group, entries: list })
      }
      list.push(entry)
    }
    return groups
  })

  const image = new Image()
  let hidden: HTMLCanvasElement | undefined
  let hiddenCtx: CanvasRenderingContext2D | undefined

  const filterString = createMemo(() => {
    const parts: string[] = []
    if (brightness() !== 100) parts.push(`brightness(${brightness()}%)`)
    if (contrast() !== 100) parts.push(`contrast(${contrast()}%)`)
    if (saturation() !== 100) parts.push(`saturate(${saturation()}%)`)
    if (grayscale()) parts.push("grayscale(100%)")
    if (invert()) parts.push("invert(100%)")
    return parts.length > 0 ? parts.join(" ") : "none"
  })

  const zoomPercent = createMemo(() => `${Math.round(zoom() * 100)}%`)

  // --- Dibuix ---------------------------------------------------------------

  const draw = () => {
    const canvas = canvasRef
    const current = dims()
    if (!canvas || !current) return
    const { width, height } = size()
    if (width === 0 || height === 0) return
    const dpr = window.devicePixelRatio || 1
    const pixelWidth = Math.round(width * dpr)
    const pixelHeight = Math.round(height * dpr)
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth
      canvas.height = pixelHeight
    }
    const g = canvas.getContext("2d")
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, width, height)
    if (!image.complete || image.naturalWidth === 0) return

    const z = zoom()
    const angle = (rotation() * Math.PI) / 180
    const scaleX = flipH() ? -z : z
    const scaleY = flipV() ? -z : z

    g.save()
    g.translate(width / 2 + panX(), height / 2 + panY())
    g.rotate(angle)
    g.scale(scaleX, scaleY)
    g.filter = filterString()
    g.imageSmoothingEnabled = smooth() && z < 4
    g.imageSmoothingQuality = "high"
    g.drawImage(image, -current.width / 2, -current.height / 2, current.width, current.height)
    g.restore()

    if (grid()) {
      g.save()
      g.translate(width / 2 + panX(), height / 2 + panY())
      g.rotate(angle)
      g.scale(scaleX, scaleY)
      g.lineWidth = 1 / z
      g.strokeStyle = "rgba(140, 140, 140, 0.8)"
      g.beginPath()
      for (const fraction of [1 / 3, 2 / 3]) {
        const x = -current.width / 2 + current.width * fraction
        const y = -current.height / 2 + current.height * fraction
        g.moveTo(x, -current.height / 2)
        g.lineTo(x, current.height / 2)
        g.moveTo(-current.width / 2, y)
        g.lineTo(current.width / 2, y)
      }
      g.stroke()
      g.strokeStyle = "rgba(140, 140, 140, 0.5)"
      g.strokeRect(-current.width / 2, -current.height / 2, current.width, current.height)
      g.restore()
    }
  }

  createEffect(() => {
    size()
    dims()
    zoom()
    panX()
    panY()
    rotation()
    flipH()
    flipV()
    filterString()
    grid()
    smooth()
    draw()
  })

  // --- Matriu de transformació (pantalla ↔ imatge) --------------------------

  const linearMatrix = (z: number) =>
    new DOMMatrix().rotateSelf(rotation()).scaleSelf(flipH() ? -z : z, flipV() ? -z : z)

  const forwardMatrix = () => {
    const { width, height } = size()
    return new DOMMatrix()
      .translateSelf(width / 2 + panX(), height / 2 + panY())
      .multiplySelf(linearMatrix(zoom()))
  }

  const pixelAt = (clientX: number, clientY: number): Pixel | undefined => {
    const stage = stageRef
    const current = dims()
    if (!stage || !current || !hiddenCtx) return undefined
    const rect = stage.getBoundingClientRect()
    const inverse = forwardMatrix().inverse()
    const point = inverse.transformPoint(new DOMPoint(clientX - rect.left, clientY - rect.top))
    const x = Math.round(point.x + current.width / 2)
    const y = Math.round(point.y + current.height / 2)
    if (x < 0 || y < 0 || x >= current.width || y >= current.height) return undefined
    try {
      const data = hiddenCtx.getImageData(x, y, 1, 1).data
      return { x, y, r: data[0], g: data[1], b: data[2], a: data[3] }
    } catch {
      return undefined
    }
  }

  // --- Ajust -----------------------------------------------------------------

  const effectiveSize = () => {
    const current = dims()
    if (!current) return { width: 1, height: 1 }
    return rotation() % 180 === 0
      ? { width: current.width, height: current.height }
      : { width: current.height, height: current.width }
  }

  const applyFit = (mode: "fit" | "width" | "height") => {
    const { width, height } = size()
    const effective = effectiveSize()
    if (width === 0 || height === 0) return
    const target =
      mode === "width"
        ? width / effective.width
        : mode === "height"
          ? height / effective.height
          : Math.min(width / effective.width, height / effective.height)
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, target)))
    setPanX(0)
    setPanY(0)
  }

  const resetAll = () => {
    setZoom(1)
    setPanX(0)
    setPanY(0)
    setRotation(0)
    setFlipH(false)
    setFlipV(false)
    setBrightness(100)
    setContrast(100)
    setSaturation(100)
    setGrayscale(false)
    setInvert(false)
    setGrid(false)
    setSmooth(true)
  }

  // --- Events ----------------------------------------------------------------

  let dragState:
    | { pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean }
    | undefined

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)
    dragState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: panX(),
      originY: panY(),
      moved: false,
    }
    setPanning(true)
  }

  const onPointerMove = (event: PointerEvent) => {
    if (dragState && event.pointerId === dragState.pointerId) {
      const dx = event.clientX - dragState.startX
      const dy = event.clientY - dragState.startY
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragState.moved = true
      setPanX(dragState.originX + dx)
      setPanY(dragState.originY + dy)
      return
    }
    setPixel(pixelAt(event.clientX, event.clientY))
  }

  const onPointerUp = (event: PointerEvent) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return
    const state = dragState
    dragState = undefined
    setPanning(false)
    if (!state.moved) {
      const current = pixelAt(event.clientX, event.clientY)
      if (current) {
        const hex = pixelHex(current)
        void ctx.system.copy(hex).then(() => {
          ctx.toast.show({ title: ctx.t("image.copiedColor"), description: hex })
        })
      }
    }
  }

  const onWheel = (event: WheelEvent) => {
    event.preventDefault()
    const stage = stageRef
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    const mx = event.clientX - rect.left
    const my = event.clientY - rect.top
    const { width, height } = size()
    const oldZoom = zoom()
    const factor = Math.exp(-event.deltaY * 0.0015)
    const newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, oldZoom * factor))
    if (newZoom === oldZoom) return
    // Manté sota el cursor el punt d'imatge que hi ha ara.
    const relative = new DOMPoint(mx - width / 2 - panX(), my - height / 2 - panY())
    const imagePoint = linearMatrix(oldZoom).inverse().transformPoint(relative)
    const moved = linearMatrix(newZoom).transformPoint(imagePoint)
    setPanX(panX() + (mx - width / 2) - moved.x)
    setPanY(panY() + (my - height / 2) - moved.y)
    setZoom(newZoom)
  }

  const onDoubleClick = () => {
    if (Math.abs(zoom() - 1) < 0.01) applyFit("fit")
    else {
      setZoom(1)
      setPanX(0)
      setPanY(0)
    }
  }

  const zoomBy = (factor: number) => {
    setZoom((current) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * factor)))
  }

  onMount(() => {
    hidden = document.createElement("canvas")
    hiddenCtx = hidden.getContext("2d", { willReadFrequently: true }) ?? undefined
    image.onload = () => {
      setDims({ width: image.naturalWidth, height: image.naturalHeight })
      if (hidden && hiddenCtx) {
        hidden.width = image.naturalWidth
        hidden.height = image.naturalHeight
        hiddenCtx.drawImage(image, 0, 0)
      }
      applyFit("fit")
    }
    image.onerror = () => setLoadFailed(true)
    image.src = props.url

    const stage = stageRef
    if (stage) {
      stage.addEventListener("wheel", onWheel, { passive: false })
      const observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect
        if (rect) setSize({ width: rect.width, height: rect.height })
      })
      observer.observe(stage)
      onCleanup(() => {
        stage.removeEventListener("wheel", onWheel)
        observer.disconnect()
      })
    }
  })

  const cycleBackground = () => {
    setBackground((current) => (current === "checker" ? "dark" : current === "dark" ? "light" : "checker"))
  }

  const backgroundLabel = createMemo(() =>
    background() === "checker"
      ? ctx.t("image.background.checker")
      : background() === "dark"
        ? ctx.t("image.background.dark")
        : ctx.t("image.background.light"),
  )

  const pixelText = createMemo(() => {
    const current = pixel()
    if (!current) return ""
    const alpha = current.a < 255 ? ` · α ${Math.round((current.a / 255) * 100)}%` : ""
    return `${current.x}, ${current.y} · ${pixelHex(current)} · rgb(${current.r}, ${current.g}, ${current.b})${alpha}`
  })

  return (
    <div class="pt-image">
      <div class="pt-toolbar pt-toolbar-sub">
        <ui.Tooltip value={ctx.t("image.zoomOut")}>
          <ui.IconButton icon="minus" label={ctx.t("image.zoomOut")} onClick={() => zoomBy(1 / 1.25)} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.actualSize")}>
          <ui.Button
            size="small"
            onClick={() => {
              setZoom(1)
              setPanX(0)
              setPanY(0)
            }}
          >
            {zoomPercent()}
          </ui.Button>
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.zoomIn")}>
          <ui.IconButton icon="plus" label={ctx.t("image.zoomIn")} onClick={() => zoomBy(1.25)} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.fit")}>
          <ui.IconButton icon="outline-maximize" label={ctx.t("image.fit")} onClick={() => applyFit("fit")} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.fitWidth")}>
          <ui.IconButton icon="expand" label={ctx.t("image.fitWidth")} onClick={() => applyFit("width")} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.fitHeight")}>
          <ui.IconButton icon="collapse" label={ctx.t("image.fitHeight")} onClick={() => applyFit("height")} />
        </ui.Tooltip>
        <span class="pt-gap" />
        <ui.Tooltip value={ctx.t("image.rotateLeft")}>
          <ui.IconButton
            icon="outline-undo"
            label={ctx.t("image.rotateLeft")}
            onClick={() => setRotation((r) => (r + 270) % 360)}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.rotateRight")}>
          <ui.IconButton
            icon="outline-rotate-clockwise"
            label={ctx.t("image.rotateRight")}
            onClick={() => setRotation((r) => (r + 90) % 360)}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.flipHorizontal")}>
          <ui.IconButton
            icon="split"
            label={ctx.t("image.flipHorizontal")}
            pressed={flipH()}
            onClick={() => setFlipH((v) => !v)}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.flipVertical")}>
          <ui.IconButton
            icon="layout-bottom"
            label={ctx.t("image.flipVertical")}
            pressed={flipV()}
            onClick={() => setFlipV((v) => !v)}
          />
        </ui.Tooltip>
        <span class="pt-gap" />
        <ui.Tooltip value={ctx.t("image.metadata")}>
          <ui.IconButton
            icon="info"
            label={ctx.t("image.metadata")}
            pressed={showMeta()}
            onClick={() => void toggleMeta()}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.options")}>
          <ui.IconButton
            icon="sliders"
            label={ctx.t("image.options")}
            pressed={showOptions()}
            onClick={() => setShowOptions((v) => !v)}
          />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.grid")}>
          <ui.IconButton icon="dot-grid" label={ctx.t("image.grid")} pressed={grid()} onClick={() => setGrid((v) => !v)} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.smooth")}>
          <ui.IconButton
            icon="select-element"
            label={ctx.t("image.smooth")}
            pressed={smooth()}
            onClick={() => setSmooth((v) => !v)}
          />
        </ui.Tooltip>
        <ui.Tooltip value={backgroundLabel()}>
          <ui.IconButton icon="photo" label={backgroundLabel()} onClick={cycleBackground} />
        </ui.Tooltip>
        <ui.Tooltip value={ctx.t("image.reset")}>
          <ui.IconButton icon="outline-reset" label={ctx.t("image.reset")} onClick={resetAll} />
        </ui.Tooltip>
      </div>
      <Show when={showOptions()}>
        <div class="pt-image-options">
          <label class="pt-image-slider">
            <span>{ctx.t("image.brightness")}</span>
            <input
              type="range"
              min={0}
              max={200}
              value={brightness()}
              onInput={(event) => setBrightness(Number((event.currentTarget as HTMLInputElement).value))}
            />
            <span class="pt-image-value">{brightness()}%</span>
          </label>
          <label class="pt-image-slider">
            <span>{ctx.t("image.contrast")}</span>
            <input
              type="range"
              min={0}
              max={200}
              value={contrast()}
              onInput={(event) => setContrast(Number((event.currentTarget as HTMLInputElement).value))}
            />
            <span class="pt-image-value">{contrast()}%</span>
          </label>
          <label class="pt-image-slider">
            <span>{ctx.t("image.saturation")}</span>
            <input
              type="range"
              min={0}
              max={200}
              value={saturation()}
              onInput={(event) => setSaturation(Number((event.currentTarget as HTMLInputElement).value))}
            />
            <span class="pt-image-value">{saturation()}%</span>
          </label>
          <ui.Button
            size="small"
            class={grayscale() ? "pt-toggle-active" : undefined}
            onClick={() => setGrayscale((v) => !v)}
          >
            {ctx.t("image.grayscale")}
          </ui.Button>
          <ui.Button
            size="small"
            class={invert() ? "pt-toggle-active" : undefined}
            onClick={() => setInvert((v) => !v)}
          >
            {ctx.t("image.invert")}
          </ui.Button>
        </div>
      </Show>
      <Show when={showMeta()}>
        <div class="pt-image-meta">
          <Show when={metaState().loading}>
            <div class="pt-history-status">{ctx.t("image.metadataLoading")}</div>
          </Show>
          <Show when={!metaState().loading && metaState().error}>
            <div class="pt-history-status">{metaState().error}</div>
          </Show>
          <Show when={!metaState().loading && !metaState().error && metaGroups().length === 0}>
            <div class="pt-history-status">{ctx.t("image.metadataNone")}</div>
          </Show>
          <For each={metaGroups()}>
            {(group) => (
              <div class="pt-meta-group">
                <div class="pt-meta-group-title">{group.name}</div>
                <For each={group.entries}>
                  {(entry) => (
                    <div class="pt-meta-row">
                      <span class="pt-meta-key">{entry.key}</span>
                      <span class="pt-meta-value" title={entry.value}>
                        {entry.value}
                      </span>
                    </div>
                  )}
                </For>
              </div>
            )}
          </For>
        </div>
      </Show>
      <Show
        when={loadFailed()}
        fallback={
          <div
            class="pt-image-stage"
            classList={{
              "pt-image-panning": panning(),
              "pt-image-checker": background() === "checker",
              "pt-image-dark": background() === "dark",
              "pt-image-light": background() === "light",
            }}
            ref={stageRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => setPixel(undefined)}
            onDblClick={onDoubleClick}
          >
            <canvas class="pt-image-canvas" ref={canvasRef} />
          </div>
        }
      >
        <div class="pt-viewer-error">{ctx.t("image.loadFailed")}</div>
      </Show>
      <div class="pt-viewer-info">
        <Show
          when={dims()}
          fallback={<span>{ctx.t("viewer.loading")}</span>}
        >
          {(current) => (
            <span>
              {current().width} × {current().height} · {formatBytes(props.size, ctx.locale.locale())} · {props.mime}
              {rotation() !== 0 ? ` · ${rotation()}°` : ""}
            </span>
          )}
        </Show>
        <span class="pt-gap" />
        <Show when={pixelText()}>
          <span class="pt-image-pixel">{pixelText()}</span>
        </Show>
        <Show when={!pixelText()}>
          <span class="pt-viewer-meta">{ctx.t("image.pixelHint")}</span>
        </Show>
      </div>
    </div>
  )
}
