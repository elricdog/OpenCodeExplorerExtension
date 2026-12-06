import { Show } from "solid-js"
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
  type SessionRef,
} from "@opencode/plugin/gui"
import { PersonalTools } from "../rpc.js"
import {
  basenameOf,
  canonicalViewerTabId,
  joinPath,
  openInViewer,
  pathFromViewerTabId,
  relativeToRoot,
  viewerTabId,
  type ViewerLayout,
} from "./opener.js"
import { definition } from "./definition.js"
import { requestLine, splitEnabled, splitPartner } from "./bus.js"
import { ExplorerView } from "./explorer.js"
import { GitView } from "./git.js"
import { QuickOpenView } from "./quickopen.js"
import { SearchView } from "./search.js"
import { SettingsView } from "./settings.js"
import { ViewerHost } from "./viewer/index.js"
import css from "./styles.css?inline"

interface OpenFileEvent {
  path: string
  directory: string
  sessionID: string
  line?: number
}

export const setup: Plugin.Setup<typeof definition> = (ctx) => {
  ctx.add(Style, css)

  const tabKey = (tab: string) => `${ctx.id}:${tab}`

  const explorerTab: PanelTab = {
    id: "explorer",
    get title() {
      return ctx.t("tab.explorer")
    },
    closable: "compact",
  }

  const gitTab: PanelTab = {
    id: "git",
    get title() {
      return ctx.t("tab.git")
    },
    closable: "compact",
  }

  const quickOpenTab: PanelTab = {
    id: "quickopen",
    get title() {
      return ctx.t("tab.quickOpen")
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

  // The side panel: "Explorer", "Search", "Quick open" and "Git" tabs.
  ctx.add(Panel, {
    id: "tools",
    region: "side",
    list: (input) =>
      input.open.flatMap((id) =>
        id === "explorer"
          ? [explorerTab]
          : id === "search"
            ? [searchTab]
            : id === "git"
              ? [gitTab]
              : id === "quickopen"
                ? [quickOpenTab]
                : [],
      ),
    render: (props) => (
      <Show
        when={props.tab.id === "explorer"}
        fallback={
          <Show
            when={props.tab.id === "search"}
            fallback={
              <Show
                when={props.tab.id === "quickopen"}
                fallback={<GitView session={props.session} screen={props.screen} />}
              >
                <QuickOpenView session={props.session} screen={props.screen} />
              </Show>
            }
          >
            <SearchView session={props.session} screen={props.screen} />
          </Show>
        }
      >
        <ExplorerView session={props.session} screen={props.screen} />
      </Show>
    ),
  })

  // The viewer panel: one tab per open file, anywhere on disk. With the split
  // view enabled, a second file renders side by side (the panel widens).
  const viewerTabs = new Map<string, PanelTab>()
  ctx.add(Panel, {
    id: "viewer",
    region: "side",
    width: 720,
    normalize: (input) => canonicalViewerTabId(input.id),
    list: (input) => input.open.flatMap((id) => viewerTab(input.screen, id)),
    render: (props) => {
      const partner = splitPartner()
      if (splitEnabled() && partner) {
        const partnerTab: PanelTab = {
          id: viewerTabId(partner),
          title: basenameOf(partner),
          closable: "hover",
          file: relativeToRoot(props.screen.file.root, partner),
        }
        return (
          <div class="pt-viewer-split">
            <div class="pt-viewer-split-half">
              <ViewerHost tab={props.tab} session={props.session} screen={props.screen} />
            </div>
            <div class="pt-viewer-split-half">
              <ViewerHost tab={partnerTab} session={props.session} screen={props.screen} />
            </div>
          </div>
        )
      }
      return <ViewerHost tab={props.tab} session={props.session} screen={props.screen} />
    },
  })

  function viewerTab(screen: { file: { root: string } }, id: string): PanelTab[] {
    const path = pathFromViewerTabId(id)
    if (!path) return []
    const cacheKey = `${id}|${screen.file.root}`
    const cached = viewerTabs.get(cacheKey)
    if (cached) return [cached]
    const relative = relativeToRoot(screen.file.root, path)
    const tab: PanelTab = {
      id,
      title: basenameOf(path),
      closable: "hover",
      file: relative,
    }
    viewerTabs.set(cacheKey, tab)
    return [tab]
  }

  /** Obre un fitxer absolut al panell Visualitzador de la sessió indicada. */
  const openFileInViewer = (absolutePath: string, session: SessionRef) => {
    openInViewer(ctx as unknown as { id: string; layout: ViewerLayout }, absolutePath, session)
  }

  // Commands: command palette, keybinds and Settings > Shortcuts.
  ctx.add(Command, (): Command => ({
    id: "explorer",
    get title() {
      return ctx.t("command.explorer")
    },
    keywords: "explorer files tree directory project",
    section: "session",
    bind: "mod+shift+e",
    run: () => toggleTab("explorer"),
  }))

  ctx.add(Command, (): Command => ({
    id: "git",
    get title() {
      return ctx.t("command.git")
    },
    keywords: "git changes diff review",
    section: "session",
    bind: "mod+shift+g",
    run: () => toggleTab("git"),
  }))

  ctx.add(Command, (): Command => ({
    id: "quick-open",
    get title() {
      return ctx.t("command.quickOpen")
    },
    keywords: "quick open file search fuzzy recent pinned goto",
    section: "session",
    bind: "mod+shift+o",
    run: () => toggleTab("quickopen"),
  }))

  ctx.add(Command, (): Command => ({
    id: "search",
    get title() {
      return ctx.t("command.search")
    },
    keywords: "search find content grep text references",
    section: "session",
    bind: "mod+shift+f",
    run: () => toggleTab("search"),
  }))

  const pickFileInViewer = async () => {
    const session = ctx.sessions.current()
    if (!session) {
      ctx.toast.show({ title: ctx.t("toast.noSession") })
      return
    }
    if (!ctx.desktop) return
    const picked = await ctx.desktop.pick({
      multiple: true,
      title: ctx.t("command.openFile"),
    })
    for (const path of picked) openFileInViewer(path, session)
  }

  ctx.add(Command, (): Command => ({
    id: "open-file",
    get title() {
      return ctx.t("command.openFile")
    },
    keywords: "open file viewer view image code markdown binary hex",
    section: "session",
    run: () => void pickFileInViewer(),
  }))

  ctx.add(Command, (): Command => ({
    id: "reveal-project",
    get title() {
      return ctx.t("command.reveal")
    },
    keywords: "reveal explorer folder project",
    section: "session",
    run: () => {
      const session = ctx.sessions.current()
      if (!session) {
        ctx.toast.show({ title: ctx.t("toast.noSession") })
        return
      }
      if (!ctx.desktop) return
      void ctx.desktop.reveal(session.directory).then((ok) => {
        if (!ok) ctx.toast.show({ title: ctx.t("toast.revealFailed"), variant: "error" })
      })
    },
  }))

  // Items in the side panel's + menu.
  ctx.add(MenuItem, (): SessionPanelMenuItem => {
    const session = ctx.sessions.current()
    return {
      menu: "session.panel",
      id: "explorer",
      title: ctx.t("menu.explorer"),
      icon: "file-tree",
      keybind: `${ctx.id}.explorer`,
      opened: !!session && ctx.layout.state(tabKey("explorer"), session) !== "closed",
      run: () => toggleTab("explorer"),
    }
  })

  ctx.add(MenuItem, (): SessionPanelMenuItem => {
    const session = ctx.sessions.current()
    return {
      menu: "session.panel",
      id: "git",
      title: ctx.t("menu.git"),
      icon: "branch",
      keybind: `${ctx.id}.git`,
      opened: !!session && ctx.layout.state(tabKey("git"), session) !== "closed",
      run: () => toggleTab("git"),
    }
  })

  ctx.add(MenuItem, (): SessionPanelMenuItem => {
    const session = ctx.sessions.current()
    return {
      menu: "session.panel",
      id: "quick-open",
      title: ctx.t("menu.quickOpen"),
      icon: "magnifying-glass",
      keybind: `${ctx.id}.quick-open`,
      opened: !!session && ctx.layout.state(tabKey("quickopen"), session) !== "closed",
      run: () => toggleTab("quickopen"),
    }
  })

  ctx.add(MenuItem, (): SessionPanelMenuItem => {
    const session = ctx.sessions.current()
    return {
      menu: "session.panel",
      id: "search",
      title: ctx.t("menu.search"),
      icon: "magnifying-glass-menu",
      keybind: `${ctx.id}.search`,
      opened: !!session && ctx.layout.state(tabKey("search"), session) !== "closed",
      run: () => toggleTab("search"),
    }
  })

  ctx.add(MenuItem, (): SessionPanelMenuItem => ({
    menu: "session.panel",
    id: "viewer-open",
    title: ctx.t("menu.openFileViewer"),
    icon: "eye",
    run: () => void pickFileInViewer(),
  }))

  // Settings page.
  ctx.add(SettingsPage, {
    id: "personal-tools",
    get title() {
      return ctx.t("settings.title")
    },
    icon: "puzzle",
    get entries() {
      return [{ id: "personal-tools", title: ctx.t("settings.title"), keywords: "personal tools explorer git viewer" }]
    },
    render: () => <SettingsView />,
  })

  // The server's `open_file` tool emits `openFile`; open the file in the plugin viewer panel.
  const normalizeDirectory = (value: string) => {
    const trimmed = value.replace(/\\/g, "/").replace(/\/+$/, "")
    return ctx.desktop?.os === "windows" ? trimmed.toLowerCase() : trimmed
  }

  const off = ctx.client.rpc(PersonalTools).events.on("openFile", (event) => {
    const data = event.data as unknown as OpenFileEvent
    const target = ctx.sessions.list().find((session) => session.id === data.sessionID)
    const current = ctx.sessions.current()
    const fallback =
      !target && current && normalizeDirectory(current.directory) === normalizeDirectory(data.directory)
        ? current
        : undefined
    const session = target ?? fallback
    if (!session) return
    const absolute = joinPath(data.directory, data.path)
    if (typeof data.line === "number" && data.line >= 1) requestLine(absolute, Math.trunc(data.line))
    openFileInViewer(absolute, session)
  })
  onCleanup(off)
}
