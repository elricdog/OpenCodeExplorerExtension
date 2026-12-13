import { onCleanup } from "solid-js"
import { Command, MenuItem, Panel, Style, type PanelTab, type Plugin, type SessionPanelMenuItem } from "@opencode/plugin/gui"
import { Explorer } from "../rpc.js"
import { definition } from "./definition.js"
import { ManagerView } from "./manager.js"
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

  const filesTab: PanelTab = {
    id: "files",
    get title() {
      return ctx.t("tab.files")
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
    list: (input) => (input.open.includes("files") ? [filesTab] : []),
    render: (props) => <ManagerView session={props.session} />,
    enter: () => window.dispatchEvent(new CustomEvent("opencode-explorer:focus")),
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

  // The server's `open_file` tool emits `openFile`; the viewer panel arrives in a later phase.
  const off = ctx.client.rpc(Explorer).events.on("openFile", (event) => {
    const data = event.data as unknown as OpenFileEvent
    void data
    ctx.toast.show({ title: ctx.t("toast.viewerSoon") })
  })
  onCleanup(off)
}