import { Show, createSignal, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { Explorer } from "../../rpc.js"
import type { FsReadTextResult } from "../../rpc.js"
import type { definition } from "../definition.js"

/** JSON viewer: pretty-printed tree as text (invalid JSON falls back to raw). */
export function JsonViewer(props: { path: string }) {
  const ctx = usePlugin<typeof definition>()
  const [text, setText] = createSignal("")
  const [error, setError] = createSignal<string | undefined>(undefined)
  const [loading, setLoading] = createSignal(true)

  onMount(async () => {
    try {
      const result = (await ctx.client.rpc(Explorer).fsReadText({ path: props.path })) as FsReadTextResult
      if (result.error) {
        setError(result.error)
        return
      }
      try {
        setText(JSON.stringify(JSON.parse(result.text), null, 2))
      } catch {
        setText(result.text)
      }
    } finally {
      setLoading(false)
    }
  })

  return (
    <div class="exp-viewer">
      <Show when={loading()}>
        <div class="exp-viewer-status">…</div>
      </Show>
      <Show when={error()}>
        <div class="exp-viewer-status exp-viewer-warn">{error()}</div>
      </Show>
      <pre class="exp-viewer-json">{text()}</pre>
    </div>
  )
}