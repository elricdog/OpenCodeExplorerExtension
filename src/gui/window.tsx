import { onCleanup } from "solid-js"
import {
  Command,
  MenuItem,
  Panel,
  SettingsPage,
  Style,
  type PanelTab,
  type Plugin,
  type SessionPanelMenuItem,
} from "@opencode/plugin/gui"
import { Explorer } from "../rpc.js"
import { definition } from "./definition.js"
import { ManagerView } from "./manager.js"
import { SearchView } from "./search.js"
import { QuickOpenView } from "./quickopen.js"
import { ViewerHost } from "./viewer/index.js"
import { dirtyPaths } from "./viewer/dirty.js"
import { defaultPrefs } from "./definition.js"
import css from "./styles.css?inline"

import { basenameOf, joinPath, viewerIsEdit, viewerPathOf, viewerTabId } from "./paths.js"

interface OpenFileEvent {
  path: string
  directory: string
  sessionID: string
  line?: number
}

export const setup: Plugin.Setup<typeof definition> = (ctx) => {
  ctx.add(Style, css)

  const tabKey = (tab: string) => `${ctx.id}:${tab}`

  const filesTab: PanelTab = {
    id: "files",
    get title() {
      return ctx.t("tab.files")
    },
    closable: "compact",
  }

  const searchTab: PanelTab = {
    id: "search",
    get title() {
      return ctx.t("tab.search")
    },
    closable: "compact",
  }

  const quickOpenTab: PanelTab = {
    id: "quickopen",
    get title() {
      return ctx.t("tab.quickopen")
    },
    closable: "compact",
  }

  const toggleFiles = () => {
    const session = ctx.sessions.current()
    if (!session) {
      ctx.toast.show({ title: ctx.t("toast.noSession") })
      return
    }
    const key = tabKey("files")
    if (ctx.layout.state(key, session) === "visible") ctx.layout.close(key, session)
    else ctx.layout.open(key, session, { tab: "select", background: true })
  }

  // The side panel: the "Files" tab (dual-pane file manager).
  ctx.add(Panel, {
    id: "files",
    region: "side",
    wide: true,
    list: (input) =>
      input.open.flatMap((id) =>
        id === "files" ? [filesTab] : id === "search" ? [searchTab] : id === "quickopen" ? [quickOpenTab] : [],
      ),
    render: (props) =>
      props.tab.id === "search" ? (
        <SearchView session={props.session} />
      ) : props.tab.id === "quickopen" ? (
        <QuickOpenView session={props.session} />
      ) : (
        <ManagerView session={props.session} />
      ),
    enter: () => window.dispatchEvent(new CustomEvent("opencode-explorer:focus")),
  })

  // The viewer panel: one tab per open file, anywhere on disk.
  const viewerTabs = new Map<string, PanelTab>()
  ctx.add(Panel, {
    id: "viewer",
    region: "side",
    width: 720,
    list: (input) =>
      input.open.flatMap((id) => {
        const path = viewerPathOf(id)
        if (!path) return []
        const cached = viewerTabs.get(id)
        if (cached) return [cached]
        const tab: PanelTab = {
          id,
          get title() {
            return basenameOf(path) + (dirtyPaths().has(path) ? " ●" : "")
          },
          closable: "hover",
        }
        viewerTabs.set(id, tab)
        return [tab]
      }),
    render: (props) => {
      const path = viewerPathOf(props.tab.id)
      return path ? <ViewerHost path={path} edit={viewerIsEdit(props.tab.id)} /> : <div />
    },
  })

  // Commands: command palette, keybinds and Settings > Shortcuts.
  ctx.add(Command, (): Command => ({
    id: "files",
    get title() {
      return ctx.t("command.files")
    },
    keywords: "explorer files tree directory manager commander",
    section: "session",
    bind: "mod+shift+e",
    run: () => toggleFiles(),
  }))

  const toggleTab = (tab: string) => {
    const session = ctx.sessions.current()
    if (!session) {
      ctx.toast.show({ title: ctx.t("toast.noSession") })
      return
    }
    const key = tabKey(tab)
    if (ctx.layout.state(key, session) === "visible") ctx.layout.close(key, session)
    else ctx.layout.open(key, session, { tab: "select", background: true })
  }

  ctx.add(Command, (): Command => ({
    id: "search",
    get title() {
      return ctx.t("command.search")
    },
    keywords: "search find content grep text",
    section: "session",
    // Ctrl+Shift+F belongs to the app (session search); pick a free chord.
    bind: "mod+shift+g",
    run: () => toggleTab("search"),
  }))

  ctx.add(Command, (): Command => ({
    id: "quick-open",
    get title() {
      return ctx.t("command.quickopen")
    },
    keywords: "quick open file goto fuzzy",
    section: "session",
    // Ctrl+Shift+O/P belong to the app; pick a free chord.
    bind: "mod+shift+u",
    run: () => toggleTab("quickopen"),
  }))

  ctx.add(Command, (): Command => ({
    id: "help",
    get title() {
      return ctx.t("command.help")
    },
    keywords: "help documentation keyboard shortcuts guide",
    section: "session",
    run: () => {
      window.dispatchEvent(new CustomEvent("opencode-explorer:help"))
    },
  }))

  // Items in the side panel's + menu.
  ctx.add(MenuItem, (): SessionPanelMenuItem => {
    const session = ctx.sessions.current()
    return {
      menu: "session.panel",
      id: "files",
      title: ctx.t("menu.files"),
      icon: "file-tree",
      keybind: `${ctx.id}.files`,
      opened: !!session && ctx.layout.state(tabKey("files"), session) !== "closed",
      run: () => toggleFiles(),
    }
  })

  ctx.add(MenuItem, (): SessionPanelMenuItem => {
    const session = ctx.sessions.current()
    return {
      menu: "session.panel",
      id: "search",
      title: ctx.t("menu.search"),
      icon: "magnifying-glass",
      keybind: `${ctx.id}.search`,
      opened: !!session && ctx.layout.state(tabKey("search"), session) !== "closed",
      run: () => toggleTab("search"),
    }
  })

  ctx.add(MenuItem, (): SessionPanelMenuItem => {
    const session = ctx.sessions.current()
    return {
      menu: "session.panel",
      id: "quick-open",
      title: ctx.t("menu.quickopen"),
      icon: "magnifying-glass-menu",
      keybind: `${ctx.id}.quick-open`,
      opened: !!session && ctx.layout.state(tabKey("quickopen"), session) !== "closed",
      run: () => toggleTab("quickopen"),
    }
  })

  ctx.add(MenuItem, (): SessionPanelMenuItem => ({
    menu: "session.panel",
    id: "help",
    title: ctx.t("menu.help"),
    icon: "help",
    keybind: `${ctx.id}.help`,
    opened: false,
    run: () => {
      window.dispatchEvent(new CustomEvent("opencode-explorer:help"))
    },
  }))

  // The plugin's settings page.
  ctx.add(SettingsPage, (): SettingsPage => ({
    id: "explorer",
    title: ctx.t("settings.title"),
    icon: "file-tree",
    entries: [
      { id: "explorer", title: ctx.t("settings.title"), description: ctx.t("settings.description"), keywords: "explorer files manager" },
      { id: "explorer.hidden", title: ctx.t("settings.hidden") },
      { id: "explorer.autorefresh", title: ctx.t("tool.autorefresh") },
      { id: "explorer.sync", title: ctx.t("tool.sync") },
      { id: "explorer.editor", title: ctx.t("settings.editor") },
      { id: "explorer.home", title: ctx.t("settings.home") },
      { id: "explorer.wrap", title: ctx.t("settings.wrap") },
      { id: "explorer.font", title: ctx.t("settings.font") },
    ],
    render: () => {
      const prefs = ctx.stores.prefs
      return (
        <ctx.ui.SettingsLayout title={ctx.t("settings.title")} description={ctx.t("settings.description")}>
          <ctx.ui.SettingsSection title={ctx.t("settings.section.files")}>
            <ctx.ui.SettingsRow
              id="explorer.hidden"
              title={ctx.t("settings.hidden")}
              description={ctx.t("settings.hidden.desc")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.hidden")}
                checked={prefs.value.showHidden}
                onChange={(checked) => prefs.update((draft) => { draft.showHidden = checked })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="explorer.attrs"
              title={ctx.t("settings.attrs")}
              description={ctx.t("settings.attrs.desc")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.attrs")}
                checked={prefs.value.showAttrs}
                onChange={(checked) => prefs.update((draft) => { draft.showAttrs = checked })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="explorer.autoupdate"
              title={ctx.t("settings.autoUpdate")}
              description={ctx.t("settings.autoUpdate.desc")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.autoUpdate")}
                checked={prefs.value.autoUpdate}
                onChange={(checked) => prefs.update((draft) => { draft.autoUpdate = checked })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="explorer.recycle"
              title={ctx.t("settings.recycle")}
              description={ctx.t("settings.recycle.desc")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.recycle")}
                checked={prefs.value.useRecycleBin}
                onChange={(checked) => prefs.update((draft) => { draft.useRecycleBin = checked })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="explorer.autorefresh" title={ctx.t("tool.autorefresh")} description={ctx.t("tool.autorefresh")}>
              <ctx.ui.Switch
                label={ctx.t("tool.autorefresh")}
                checked={prefs.value.autoRefresh}
                onChange={(checked) => prefs.update((draft) => { draft.autoRefresh = checked })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="explorer.sync" title={ctx.t("tool.sync")} description={ctx.t("tool.sync")}>
              <ctx.ui.Switch
                label={ctx.t("tool.sync")}
                checked={prefs.value.syncPanes}
                onChange={(checked) => prefs.update((draft) => { draft.syncPanes = checked })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="explorer.home" title={ctx.t("settings.home")} description={ctx.t("settings.home.desc")}>
              <ctx.ui.TextInput
                label={ctx.t("settings.home")}
                value={prefs.value.homePath}
                placeholder={ctx.t("settings.home.ph")}
                onInput={(value) => prefs.update((draft) => { draft.homePath = value })}
              />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>
          <ctx.ui.SettingsSection title={ctx.t("settings.section.view")}>
            <ctx.ui.SettingsRow id="explorer.editor" title={ctx.t("settings.editor")} description={ctx.t("settings.editor.desc")}>
              <ctx.ui.TextInput
                label={ctx.t("settings.editor")}
                value={prefs.value.editorApp}
                onInput={(value) => prefs.update((draft) => { draft.editorApp = value })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="explorer.wrap" title={ctx.t("settings.wrap")} description={ctx.t("settings.wrap.desc")}>
              <ctx.ui.Switch
                label={ctx.t("settings.wrap")}
                checked={prefs.value.viewerWrap}
                onChange={(checked) => prefs.update((draft) => { draft.viewerWrap = checked })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="explorer.reset" title={ctx.t("settings.reset")} description={ctx.t("settings.reset.desc")}>
              <ctx.ui.Button variant="ghost-muted" onClick={() => prefs.set(defaultPrefs())}>
                {ctx.t("settings.reset")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="explorer.font" title={ctx.t("settings.font")} description={ctx.t("settings.font.desc")}>
              <ctx.ui.TextInput
                label={ctx.t("settings.font")}
                value={String(prefs.value.viewerFontSize)}
                onInput={(value) => {
                  const size = Number(value)
                  if (Number.isFinite(size) && size >= 8 && size <= 32) {
                    prefs.update((draft) => { draft.viewerFontSize = size })
                  }
                }}
              />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>
        </ctx.ui.SettingsLayout>
      )
    },
  }))

  // The server's `open_file` tool emits `openFile`; open the file in the viewer panel.
  const off = ctx.client.rpc(Explorer).events.on("openFile", (event) => {
    const data = event.data as unknown as OpenFileEvent
    const target = ctx.sessions.list().find((session) => session.id === data.sessionID)
    const current = ctx.sessions.current()
    const normalizeDirectory = (value: string) => {
      const trimmed = value.replace(/\\/g, "/").replace(/\/+$/, "")
      return ctx.desktop?.os === "windows" ? trimmed.toLowerCase() : trimmed
    }
    const fallback =
      !target && current && normalizeDirectory(current.directory) === normalizeDirectory(data.directory)
        ? current
        : undefined
    const session = target ?? fallback
    if (!session) return
    ctx.layout.open(`${ctx.id}:${viewerTabId(joinPath(data.directory, data.path))}`, session, {
      tab: "select",
      background: true,
    })
  })
  onCleanup(off)
}