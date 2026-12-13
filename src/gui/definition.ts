import { Plugin, Store } from "@opencode/plugin/gui"
import { Schema } from "effect"

/** A folder marked as favorite, for quick access. */
export const FavoriteSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  path: Schema.String,
})

export type Favorite = typeof FavoriteSchema.Type

export const PrefsSchema = Schema.Struct({
  /** Shows dot-files in the file manager. */
  showHidden: Schema.Boolean,
  /** App name used by the "Open in editor" action, for example "code". */
  editorApp: Schema.String,
  /** Folder used by the «Home» button; empty means the session's project folder. */
  homePath: Schema.String,
  /** Recently opened files (absolute paths, newest first). */
  recentFiles: Schema.Array(Schema.String),
  /** Files pinned for quick access (absolute paths). */
  pinnedFiles: Schema.Array(Schema.String),
  /** Folders marked as favorite, in display order. */
  favorites: Schema.Array(FavoriteSchema),
  /** Default font size (px) of the code viewer. */
  viewerFontSize: Schema.Number,
  /** Word wrap in the code viewer. */
  viewerWrap: Schema.Boolean,
})

export type Prefs = typeof PrefsSchema.Type

export const definition = Plugin.define({
  i18n: {
    en: {
      "tab.files": "Files",
      "tab.search": "Search",
      "tab.quickopen": "Quick open",
      "command.files": "Explorer: toggle Files panel",
      "command.search": "Explorer: search in files…",
      "command.quickopen": "Explorer: quick open file…",
      "menu.search": "Search in files",
      "menu.quickopen": "Quick open file",
      "search.placeholder": "Search in files…",
      "search.empty": "No matches",
      "search.results": "matches",
      "search.scanned": "files scanned",
      "search.truncated": "truncated",
      "quickopen.placeholder": "Go to file…",
      "command.openFile": "Explorer: open a file in the viewer…",
      "menu.files": "Files",
      "menu.openFile": "Open a file in the viewer…",
      "settings.title": "Explorer",
      "settings.description": "Options for the opencode-explorer plugin.",
      "up": "Up",
      "home": "Home",
      "back": "Back",
      "forward": "Forward",
      "drives": "This PC",
      "column.name": "Name",
      "column.size": "Size",
      "column.date": "Date",
      "filter.placeholder": "Filter…",
      "error.load": "Could not load the directory",
      "empty": "Empty directory",
      "toast.noSession": "No active session",
      "toast.viewerSoon": "The viewer arrives in the next phase",
      "op.failed": "{path}: {error}",
      "op.noDestination": "No destination folder",
      "op.rename.title": "Rename",
      "op.mkdir.title": "New folder",
      "op.delete.title": "Delete {count} items?",
      "op.delete": "Delete",
      "viewer.truncated": "truncated",
      "viewer.fit": "Fit",
      "viewer.binary": "Binary file",
    },
    ca: {
      "tab.files": "Fitxers",
      "tab.search": "Cerca",
      "tab.quickopen": "Obertura ràpida",
      "command.files": "Explorador: mostra/amaga el panell de fitxers",
      "command.search": "Explorador: cerca dins dels fitxers…",
      "command.quickopen": "Explorador: obertura ràpida de fitxer…",
      "menu.search": "Cerca dins dels fitxers",
      "menu.quickopen": "Obertura ràpida de fitxer",
      "search.placeholder": "Cerca dins dels fitxers…",
      "search.empty": "Sense coincidències",
      "search.results": "coincidències",
      "search.scanned": "fitxers explorats",
      "search.truncated": "truncat",
      "quickopen.placeholder": "Vés al fitxer…",
      "command.openFile": "Explorador: obre un fitxer al visor…",
      "menu.files": "Fitxers",
      "menu.openFile": "Obre un fitxer al visor…",
      "settings.title": "Explorador",
      "settings.description": "Opcions del plugin opencode-explorer.",
      "up": "Pujar",
      "home": "Inici",
      "back": "Enrere",
      "forward": "Avant",
      "drives": "El meu PC",
      "column.name": "Nom",
      "column.size": "Mida",
      "column.date": "Data",
      "filter.placeholder": "Filtre…",
      "error.load": "No s'ha pogut carregar el directori",
      "empty": "Directori buit",
      "toast.noSession": "Sense sessió activa",
      "toast.viewerSoon": "El visor arriba a la propera fase",
      "op.failed": "{path}: {error}",
      "op.noDestination": "Sense directori de destinació",
      "op.rename.title": "Reanomenar",
      "op.mkdir.title": "Nova carpeta",
      "op.delete.title": "Eliminar {count} elements?",
      "op.delete": "Eliminar",
      "viewer.truncated": "truncat",
      "viewer.fit": "Ajusta",
      "viewer.binary": "Fitxer binari",
    },
  },
  stores: {
    prefs: Store.global(PrefsSchema, {
      showHidden: false,
      editorApp: "code",
      homePath: "",
      recentFiles: [],
      pinnedFiles: [],
      favorites: [],
      viewerFontSize: 13,
      viewerWrap: false,
    }),
  },
})