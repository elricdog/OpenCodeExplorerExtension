import { usePlugin } from "@opencode/plugin/gui"
import { definition } from "./definition.js"

export function SettingsView() {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const prefs = () => ctx.stores.prefs.value

  return (
    <ui.SettingsLayout title={ctx.t("settings.title")} description={ctx.t("settings.description")}>
      <ui.SettingsSection title={ctx.t("settings.section.general")}>
        <ui.SettingsRow
          id="show-git-counts"
          title={ctx.t("settings.gitCounts")}
          description={ctx.t("settings.gitCounts.description")}
        >
          <ui.Switch
            label={ctx.t("settings.gitCounts")}
            checked={prefs().showGitCounts}
            onChange={(checked) => ctx.stores.prefs.update((draft) => { draft.showGitCounts = checked })}
          />
        </ui.SettingsRow>
        <ui.SettingsRow
          id="editor-app"
          title={ctx.t("settings.editorApp")}
          description={ctx.t("settings.editorApp.description")}
        >
          <ui.TextInput
            label={ctx.t("settings.editorApp")}
            value={prefs().editorApp}
            onInput={(value) => ctx.stores.prefs.update((draft) => { draft.editorApp = value })}
          />
        </ui.SettingsRow>
        <ui.SettingsRow
          id="home-path"
          title={ctx.t("settings.homePath")}
          description={ctx.t("settings.homePath.description")}
        >
          <ui.TextInput
            label={ctx.t("settings.homePath")}
            value={prefs().homePath}
            onInput={(value) => ctx.stores.prefs.update((draft) => { draft.homePath = value })}
          />
        </ui.SettingsRow>
      </ui.SettingsSection>
      <ui.SettingsSection title={ctx.t("settings.section.viewer")}>
        <ui.SettingsRow
          id="viewer-font-size"
          title={ctx.t("settings.viewerFontSize")}
          description={ctx.t("settings.viewerFontSize.description")}
        >
          <ui.TextInput
            label={ctx.t("settings.viewerFontSize")}
            value={String(prefs().viewerFontSize)}
            onInput={(value) =>
              ctx.stores.prefs.update((draft) => {
                const parsed = Number.parseInt(value, 10)
                if (Number.isFinite(parsed)) draft.viewerFontSize = Math.min(24, Math.max(9, parsed))
              })
            }
          />
        </ui.SettingsRow>
        <ui.SettingsRow
          id="viewer-wrap"
          title={ctx.t("settings.viewerWrap")}
          description={ctx.t("settings.viewerWrap.description")}
        >
          <ui.Switch
            label={ctx.t("settings.viewerWrap")}
            checked={prefs().viewerWrap}
            onChange={(checked) => ctx.stores.prefs.update((draft) => { draft.viewerWrap = checked })}
          />
        </ui.SettingsRow>
      </ui.SettingsSection>
    </ui.SettingsLayout>
  )
}
