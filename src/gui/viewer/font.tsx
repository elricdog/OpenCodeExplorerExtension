import { Show, createEffect, createSignal, onCleanup } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { basenameOf, formatBytes } from "../opener.js"
import { definition } from "../definition.js"

const FONT_FAMILY = "ptPreviewFont"

/** Visualitzador de tipus de lletra: carrega la font amb FontFace i mostra un text d'exemple. */
export function FontViewer(props: { url: string; name: string; size: number }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const [status, setStatus] = createSignal<"loading" | "ready" | "error">("loading")
  const [sample, setSample] = createSignal(ctx.t("font.defaultSample"))
  const [fontSize, setFontSize] = createSignal(36)

  const baseName = basenameOf(props.name)
  const family = baseName.replace(/\.[^.]+$/, "")
  const format = baseName.includes(".") ? baseName.split(".").pop()!.toLowerCase() : ""

  let face: FontFace | undefined
  let generation = 0

  onCleanup(() => {
    generation += 1
    if (face) document.fonts.delete(face)
  })

  createEffect(() => {
    const url = props.url
    const current = ++generation
    setStatus("loading")
    void (async () => {
      try {
        const response = await fetch(url)
        const buffer = await response.arrayBuffer()
        if (current !== generation) return
        const loaded = new FontFace(FONT_FAMILY, buffer)
        await loaded.load()
        if (current !== generation) return
        if (face) document.fonts.delete(face)
        face = loaded
        document.fonts.add(loaded)
        setStatus("ready")
      } catch {
        if (current !== generation) return
        setStatus("error")
      }
    })()
  })

  return (
    <div class="pt-font">
      <div class="pt-toolbar pt-toolbar-sub">
        <input
          class="pt-search"
          placeholder={ctx.t("font.sample")}
          value={sample()}
          onInput={(event) => setSample((event.currentTarget as HTMLInputElement).value)}
          spellcheck={false}
        />
        <label class="pt-image-slider">
          <span>{ctx.t("font.size")}</span>
          <input
            type="range"
            min={12}
            max={96}
            value={fontSize()}
            onInput={(event) => setFontSize(Number((event.currentTarget as HTMLInputElement).value))}
          />
          <span class="pt-image-value">{fontSize()}px</span>
        </label>
      </div>
      <div class="pt-font-preview">
        <Show when={status() === "loading"}>
          <div class="pt-loading">
            <ui.Loader size="large" />
          </div>
        </Show>
        <Show when={status() === "error"}>
          <div class="pt-viewer-error">
            <span>{ctx.t("font.loadFailed")}</span>
          </div>
        </Show>
        <Show when={status() === "ready"}>
          <div style={{ "font-family": FONT_FAMILY, "font-size": `${fontSize()}px` }}>{sample()}</div>
        </Show>
      </div>
      <div class="pt-viewer-info">
        <span class="pt-viewer-badge">{format}</span>
        <span>{family}</span>
        <span class="pt-viewer-dot">·</span>
        <span>{formatBytes(props.size, ctx.locale.locale())}</span>
      </div>
    </div>
  )
}
