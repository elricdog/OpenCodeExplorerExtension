/**
 * Smoke test del bundle GUI (dist/gui-experimental.cjs).
 *
 * L'app d'escriptori provide els mòduls compartits (effect, solid-js,
 * @opencode/plugin/gui, …) en carregar el bundle; aquí els simulem amb stubs
 * permesius, executen `setup` amb un ctx simulat i comprovem el cablejat:
 * contribucions registrades, subscripció RPC i obertura de fitxers/pestanyes.
 *
 * Ús: node test/smoke.cjs   (després de `npm run build`)
 */
"use strict"

const Module = require("module")
const path = require("path")

const recorded = {
  add: [],
  layoutOpen: [],
  rpcSubscriptions: [],
  toasts: [],
}

let failures = 0
function check(label, condition) {
  if (condition) {
    console.log(`  PASS  ${label}`)
  } else {
    failures += 1
    console.log(`  FAIL  ${label}`)
  }
}

/** Stub permis: qualsevol propietat/mètoda retorna el propre stub. */
function lenient(name) {
  const fn = function () {}
  const proxy = new Proxy(fn, {
    get(_target, prop) {
      if (prop === "__name") return name
      if (prop === "then") return undefined
      if (prop === Symbol.toPrimitive) return () => name
      if (prop === Symbol.iterator) return undefined
      return lenient(`${name}.${String(prop)}`)
    },
    apply() {
      return proxy
    },
    construct() {
      return proxy
    },
  })
  return proxy
}

// --- Stubs dels mòduls compartits -----------------------------------------

const effectStub = {
  Schema: new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "Struct") return (fields) => ({ __struct: fields })
        return lenient(`effect.Schema.${String(prop)}`)
      },
    },
  ),
}

const guiStub = {
  __name: "@opencode/plugin/gui",
  Plugin: { define: (definition) => definition },
  Store: {
    global: (schema, initial) => ({ __store: "global", schema, initial }),
    session: (schema, initial) => ({ __store: "session", schema, initial }),
  },
  Command: { __name: "Command" },
  MenuItem: { __name: "MenuItem" },
  Panel: { __name: "Panel" },
  SettingsPage: { __name: "SettingsPage" },
  Style: { __name: "Style" },
  Server: { __name: "Server" },
  LinkHandler: { __name: "LinkHandler" },
  TitlebarItem: { __name: "TitlebarItem" },
  ComposerPill: { __name: "ComposerPill" },
  CodeBlock: { __name: "CodeBlock" },
  CodeBlockAction: { __name: "CodeBlockAction" },
  Slot: { __name: "Slot" },
  Theme: { __name: "Theme" },
  createKeyed: (source, fn) => {
    const value = typeof source === "function" ? source() : source
    fn(value && value.status === "active" ? value.value : value)
    return () => {}
  },
  createLatest: () => ({ latest: undefined, loading: false, error: undefined }),
  createVisitState: (initial) => [() => initial, () => {}],
  usePlugin: () => ctx,
  bindPlugin: (component) => component,
  usePanel: () => lenient("panel"),
  useDrawer: () => undefined,
}

const rpcStub = { Rpc: { define: (definition) => definition } }
const reviewStub = { Changes: { __name: "Changes" } }
const fileStub = {
  FileTree: { __name: "FileTree" },
  OpenInApp: { __name: "OpenInApp" },
  FileViewer: { __name: "FileViewer" },
}
const solidStub = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop === "onCleanup") return () => {}
      if (prop === "createMemo") return (fn) => fn()
      if (prop === "createSignal")
        return (initial) => {
          // Stub mínim fidel: el bundle fa servir tuples [getter, setter].
          let value = initial
          const getter = () => value
          const setter = (next) => {
            value = typeof next === "function" ? next(value) : next
            return value
          }
          return [getter, setter]
        }
      return lenient(`solid-js.${String(prop)}`)
    },
  },
)

const shared = new Map([
  ["effect", effectStub],
  ["@opencode/plugin/gui", guiStub],
  ["@opencode/plugin/gui/main", lenient("@opencode/plugin/gui/main")],
  ["@opencode/plugin/rpc", rpcStub],
  ["@opencode/schema/rpc", lenient("@opencode/schema/rpc")],
  ["@opencode/client", lenient("@opencode/client")],
  ["@opencode/client/effect", lenient("@opencode/client/effect")],
  ["@opencode/client/solid", lenient("@opencode/client/solid")],
  ["@opencode/plugin/gui/file", fileStub],
  ["@opencode/plugin/gui/review", reviewStub],
  ["@opencode/plugin/gui/browser", lenient("@opencode/plugin/gui/browser")],
  ["solid-js", solidStub],
  ["solid-js/web", lenient("solid-js/web")],
  ["solid-js/store", lenient("solid-js/store")],
])

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (shared.has(request)) return shared.get(request)
  return originalLoad.apply(this, arguments)
}

// --- Context simulat -------------------------------------------------------

const mockSession = {
  key: "sidecar\nses_1",
  id: "ses_1",
  tab: "tab_1",
  server: { id: "sidecar" },
  pending: false,
  location: undefined,
  visit: {},
  directory: "C:\\proj\\test",
  local: true,
  background: [],
}

const ctx = {
  id: "personal-tools",
  options: {},
  app: { name: "opencode", version: "2.4.5", channel: "prod", platform: "desktop", packaged: true },
  signal: new AbortController().signal,
  add: (registry, item) => {
    const value = typeof item === "function" ? item() : item
    recorded.add.push({ registry: registry && registry.__name, value })
    return () => {}
  },
  list: () => [],
  provide: () => () => {},
  use: () => () => ({ status: "active", value: { watch: () => () => {}, kinds: () => new Map() }, generation: 1 }),
  main: () => lenient("ipc"),
  t: (key) => key,
  plural: (key, count) => `${count} ${key}`,
  layout: {
    open: (key, session, options) => recorded.layoutOpen.push({ key, session, options }),
    close: () => {},
    toggle: () => {},
    hide: () => {},
    state: () => "closed",
    stored: () => [],
    ready: () => true,
    narrow: () => false,
    side: { opened: () => false, toggle: () => {}, menu: () => [], width: () => undefined, resize: () => {} },
    sidebar: { opened: () => true },
    scroll: { get: () => undefined, set: () => {} },
    settings: () => {},
    project: () => {},
    draft: () => {},
  },
  sessions: { list: () => [mockSession], current: () => mockSession },
  screen: { current: () => undefined },
  storage: {
    store: () => ({ value: undefined, ready: () => true, update: () => {}, set: () => {} }),
    memory: (key, options) => [() => options.initial, () => {}],
    remove: () => {},
  },
  system: { copy: async () => {}, save: async () => true, openExternal: () => {} },
  desktop: {
    os: "windows",
    zoom: () => 1,
    launch: async () => {},
    reveal: async () => true,
    installed: async () => true,
    pick: async () => [],
  },
  dialogs: { open: () => ({ close: () => {} }), confirm: async () => true, alert: async () => {}, prompt: async () => undefined, select: async () => undefined, active: () => false },
  toast: { show: (options) => { recorded.toasts.push(options); return { dismiss: () => {} } } },
  attention: { notify: async () => ({ notification: false, sound: false }) },
  tabs: { list: () => [], open: () => {}, focus: () => {}, move: () => {}, close: () => {} },
  keybinds: { keybind: () => [], keys: () => [], matches: () => false },
  commands: { run: () => true },
  links: { open: () => true, exists: () => false },
  embeds: lenient("embeds"),
  ui: lenient("ui"),
  locale: { locale: () => "ca", direction: () => "ltr" },
  appearance: { font: () => "mono", mode: () => "dark" },
  router: { path: () => "/", routing: () => false },
  workspaces: { on: () => () => {} },
  servers: { list: () => ["sidecar"], get: () => undefined },
  stores: {
    prefs: {
      value: {
        showGitCounts: true,
        editorApp: "code",
        explorerMode: "project",
        showHidden: false,
        viewerFontSize: 13,
        viewerWrap: false,
        explorerView: "list",
        explorerDetails: false,
        recentFiles: [],
        pinnedFiles: [],
        homePath: "",
        favorites: [],
      },
      ready: () => true,
      update: () => {},
      set: () => {},
    },
  },
  icons: {},
  client: {
    rpc: () => ({
      events: {
        on: (name, callback) => {
          recorded.rpcSubscriptions.push({ name, callback })
          return () => {}
        },
      },
    }),
  },
}

// --- Execució ---------------------------------------------------------------

console.log("smoke test: dist/gui-experimental.cjs")

const bundlePath = path.resolve(__dirname, "..", "dist", "gui-experimental.cjs")
const bundle = require(bundlePath)
const plugin = bundle.default ?? bundle

check("el bundle exporta un plugin amb setup", typeof plugin.setup === "function")
check("el bundle exporta i18n (en)", plugin.i18n && typeof plugin.i18n.en === "object")
check("el bundle exporta i18n (ca)", plugin.i18n && typeof plugin.i18n.ca === "object")
check("el bundle declara el store prefs", plugin.stores && plugin.stores.prefs !== undefined)

plugin.setup(ctx)

const byRegistry = (name) => recorded.add.filter((entry) => entry.registry === name).map((entry) => entry.value)

check("estil registrat (Style)", byRegistry("Style").length === 1 && typeof byRegistry("Style")[0] === "string")

const panels = byRegistry("Panel")
check("dos panells laterals registrats", panels.length === 2)
check("panell amb id 'tools' i regió 'side'", panels[0] && panels[0].id === "tools" && panels[0].region === "side")
check("panell té list i render", panels[0] && typeof panels[0].list === "function" && typeof panels[0].render === "function")
check(
  "panell del visualitzador amb id 'viewer' i amplada pròpia",
  panels[1] && panels[1].id === "viewer" && panels[1].region === "side" && panels[1].width === 720,
)

const tabs = panels[0] ? panels[0].list({ session: mockSession, screen: {}, open: ["explorer", "git", "inexistent"] }) : []
check("list retorna les pestanyes explorer i git", tabs.length === 2 && tabs[0].id === "explorer" && tabs[1].id === "git")

// Pestanya del visualitzador: id "view:" + ruta codificada.
const viewerTabId = "view:" + encodeURIComponent("C:/proj/test/a.txt")
const viewerScreen = { file: { root: "C:\\proj\\test" } }
const viewerTabs = panels[1] ? panels[1].list({ session: mockSession, screen: viewerScreen, open: [viewerTabId] }) : []
check(
  "list del visualitzador retorna la pestanya del fitxer",
  viewerTabs.length === 1 && viewerTabs[0].id === viewerTabId && viewerTabs[0].title === "a.txt",
)
check("la pestanya del visualitzador marca el fitxer relative al workspace", viewerTabs[0]?.file === "a.txt")

const quickTabs = panels[0] ? panels[0].list({ session: mockSession, screen: {}, open: ["quickopen"] }) : []
check("list del panell inclou la pestanya quickopen", quickTabs.length === 1 && quickTabs[0].id === "quickopen")

const searchTabs = panels[0] ? panels[0].list({ session: mockSession, screen: {}, open: ["search"] }) : []
check("list del panell inclou la pestanya search", searchTabs.length === 1 && searchTabs[0].id === "search")

const commands = byRegistry("Command")
const commandIds = commands.map((command) => command.id).sort()
check("sis ordres registrades", commands.length === 6)
check(
  "ordres explorer/git/open-file/quick-open/reveal-project/search",
  JSON.stringify(commandIds) === JSON.stringify(["explorer", "git", "open-file", "quick-open", "reveal-project", "search"]),
)
const explorerCommand = commands.find((command) => command.id === "explorer")
check("ordre explorer amb drecera mod+shift+e", explorerCommand && explorerCommand.bind === "mod+shift+e")

const menuItems = byRegistry("MenuItem")
check("cinc items al menú + del panell", menuItems.length === 5)
check(
  "items del menú amb menu session.panel",
  menuItems.every((item) => item.menu === "session.panel" && typeof item.run === "function"),
)

const settingsPages = byRegistry("SettingsPage")
check("pàgina de settings registrada", settingsPages.length === 1 && settingsPages[0].id === "personal-tools")

check("subscripció RPC openFile", recorded.rpcSubscriptions.length === 1 && recorded.rpcSubscriptions[0].name === "openFile")

// Simula l'esdeveniment openFile del tool del servidor.
const subscription = recorded.rpcSubscriptions[0]
subscription.callback({
  data: { path: "src/index.ts", directory: "C:\\proj\\test", sessionID: "ses_1" },
  location: { directory: "C:\\proj\\test" },
})
const expectedViewerKey = "personal-tools:view:" + encodeURIComponent("C:/proj/test/src/index.ts")
check(
  "esdeveniment openFile obre el fitxer al visualitzador",
  recorded.layoutOpen.some((call) => call.key === expectedViewerKey),
)

// Simula l'ordre explorer.
recorded.layoutOpen.length = 0
explorerCommand.run()
check(
  "ordre explorer obre la pestanya personal-tools:explorer",
  recorded.layoutOpen.some((call) => call.key === "personal-tools:explorer"),
)

// Simula l'ordre reveal-project.
recorded.layoutOpen.length = 0
const revealCommand = commands.find((command) => command.id === "reveal-project")
revealCommand.run()
check("ordre reveal-project no obre pestanyes (fa reveal)", recorded.layoutOpen.length === 0)

console.log("")
if (failures === 0) {
  console.log("SMOKE TEST: TOT CORRECTE")
} else {
  console.log(`SMOKE TEST: ${failures} FALLIDES`)
  process.exit(1)
}
