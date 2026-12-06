import { For, Show, onCleanup } from "solid-js"
import { createKeyed, usePlugin, type MountedSession, type SessionScreen } from "@opencode/plugin/gui"
import { Changes } from "@opencode/plugin/gui/review"
import { definition } from "./definition.js"

function dotClass(status: string): string {
  if (status === "added") return "pt-add"
  if (status === "deleted") return "pt-del"
  return "pt-mix"
}

export function GitView(props: { session: MountedSession; screen: SessionScreen }) {
  const ctx = usePlugin<typeof definition>()

  const changes = ctx.use(Changes)

  // Keep the change list loaded while this view shows it.
  createKeyed(changes, (live) => onCleanup(live.watch(props.screen, "tree")))

  const diffs = () => {
    const live = changes()
    return live.status === "active" ? live.value.diffs(props.session) : undefined
  }

  const ready = () => {
    const live = changes()
    return live.status === "active" && live.value.ready(props.session)
  }

  const active = () => {
    const live = changes()
    return live.status === "active" ? live.value.active(props.session) : undefined
  }

  const count = () => diffs()?.length ?? 0

  const showCounts = () => ctx.stores.prefs.value.showGitCounts

  const openReview = () => {
    const live = changes()
    if (live.status === "active") live.value.open(props.session)
  }

  const focus = (file: string) => {
    const live = changes()
    if (live.status === "active") live.value.focus(props.session, file)
  }

  return (
    <div class="pt-panel">
      <div class="pt-git-header">
        <span class="pt-git-count">
          <Show when={ready() && count() > 0}>{ctx.plural("git.count", count())}</Show>
        </span>
        <ctx.ui.Button icon="review" size="small" onClick={openReview}>
          {ctx.t("git.review")}
        </ctx.ui.Button>
      </div>
      <div class="pt-body">
        <Show when={ready()} fallback={<div class="pt-empty">{ctx.t("git.loading")}</div>}>
          <Show when={count() > 0} fallback={<div class="pt-empty">{ctx.t("git.empty")}</div>}>
            <For each={diffs() ?? []}>
              {(diff) => (
                <div
                  class="pt-git-row"
                  classList={{ "pt-active": active() === diff.file }}
                  onClick={() => focus(diff.file)}
                  title={diff.file}
                >
                  <span class={`pt-git-dot ${dotClass(diff.status)}`} />
                  <span class="pt-git-file">{diff.file}</span>
                  <Show when={showCounts()}>
                    <span class="pt-git-stats">
                      <span class="pt-plus">+{diff.additions}</span>
                      <span class="pt-minus">−{diff.deletions}</span>
                    </span>
                  </Show>
                </div>
              )}
            </For>
          </Show>
        </Show>
      </div>
    </div>
  )
}
