import { For } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import type { definition } from "./definition.js"
import { CHANGELOG } from "./changelog.js"

/** Floating changelog dialog listing every release since the first version. */
export function ChangelogDialog(props: { onClose: () => void }) {
  const ctx = usePlugin<typeof definition>()
  return (
    <div class="exp-changelog">
      <div class="exp-changelog-head">
        <span>{ctx.t("changelog.title")}</span>
        <button type="button" aria-label={ctx.t("close")} onClick={() => props.onClose()}>
          ×
        </button>
      </div>
      <div class="exp-changelog-body">
        <For each={CHANGELOG}>
          {(entry) => (
            <div class="exp-changelog-entry">
              <div class="exp-changelog-ver">
                v{entry.version} <span class="exp-changelog-date">{entry.date}</span>
              </div>
              <ul>
                <For each={entry.notes}>{(note) => <li>{note}</li>}</For>
              </ul>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}