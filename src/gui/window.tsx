import { onCleanup } from "solid-js"
import { Command, MenuItem, Panel, Style, type PanelTab, type Plugin, type SessionPanelMenuItem } from "@opencode/plugin/gui"
import { Explorer } from "../rpc.js"
import { definition } from "./definition.js"
import { ManagerView } from "./manager.js"
import { SearchView } from "./search.js"
import { QuickOpenView } from "./quickopen.js"
import { ViewerHost } from "./viewer/index.js"
import css from "./styles.css?inline"

import { basenameOf, joinPath, viewerPathOf, viewerTabId } from "./paths.js"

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
        const tab: PanelTab = { id, title: basenameOf(path), closable: "hover" }
        viewerTabs.set(id, tab)
        return [tab]
      }),
    render: (props) => {
      const path = viewerPathOf(props.tab.id)
      return path ? <ViewerHost path={path} /> : <div />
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