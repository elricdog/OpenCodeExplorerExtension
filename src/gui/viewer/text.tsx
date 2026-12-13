import { For, Show, createEffect, createSignal, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadTextResult } from "../../rpc.js"
import type { definition } from "../definition.js"
import { highlightLine } from "./highlight.js"
import { languageOf } from "./kind.js"

const MAX_LINES = 3000

/** Code/text viewer: line numbers, highlighting and an info bar. */
export function TextViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [result, setResult] = createSignal<FsReadTextResult | undefined>(undefined)
  const [loading, setLoading] = createSignal(true)

  onMount(async () => {
    try {
      setResult((await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult)
    } finally {
      setLoading(false)
    }
  })

  const lines = () => (result()?.text ?? "").split("\n").slice(0, MAX_LINES)

  return (
    <div class="exp-viewer">
      <div class="exp-viewer-bar">
        <span>{languageOf(props.path)}</span>
        <Show when={result()}>
          <span>{lines().length} línies</span>
          <span>{result()!.encoding}</span>
          <span>{result()!.size} B</span>
          <Show when={result()!.truncated}>
            <span class="exp-viewer-warn">{ctx.t("viewer.truncated")}</span>
          </Show>
        </Show>
        <Show when={result()?.error}>
          <span class="exp-viewer-warn">{result()!.error}</span>
        </Show>
      </div>
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <Show when={!loading() && result()?.text !== undefined}>
        <div class="exp-viewer-code">
          <For each={lines()}>
            {(line, index) => {
              let code: HTMLSpanElement | undefined
              createEffect(() => {
                if (code) code.innerHTML = highlightLine(line)
              })
              return (
                <div class="exp-line">
                  <span class="exp-lineno">{index() + 1}</span>
                  <span class="exp-code" ref={code} />
                </div>
              )
            }}
          </For>
        </div>
      </Show>
    </div>
  )
}