import { For, Show, createMemo, createSignal, onMount, onCleanup } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { VERSION, type definition } from "./definition.js"

/** A translated string keyed by locale code. Add a locale here to extend the help. */
export type LocaleText = Record<string, string>

/** Locales the help ships with; the picker falls back to "en". */
export const HELP_LOCALES = ["en", "ca", "es"] as const

interface KeyRow {
  keys: string
  what: LocaleText
}

interface HelpSection {
  id: string
  title: LocaleText
  keys?: KeyRow[]
  text?: LocaleText
}

const KEYS_NAV: KeyRow[] = [
  { keys: "Tab", what: { en: "Switch pane", ca: "Canvia de panell", es: "Cambiar de panel" } },
  { keys: "↑ ↓ PgUp PgDn Home End", what: { en: "Move the cursor", ca: "Mou el cursor", es: "Mover el cursor" } },
  { keys: "Enter", what: { en: "Open (folder: enter, file: viewer)", ca: "Obre (carpeta: hi entra, fitxer: visor)", es: "Abrir (carpeta: entra, archivo: visor)" } },
  { keys: "Backspace", what: { en: "Go up one folder", ca: "Puja una carpeta", es: "Subir una carpeta" } },
  { keys: "Alt+← / Alt+→", what: { en: "Pane history back / forward", ca: "Historial del panell enrere / avant", es: "Historial del panel atrás / adelante" } },
  { keys: "Space / Ins", what: { en: "Toggle selection, step down", ca: "Marca la selecció, baixa", es: "Marca la selección, baja" } },
  { keys: "Ctrl+A", what: { en: "Select all", ca: "Selecciona tot", es: "Seleccionar todo" } },
  { keys: "Esc", what: { en: "Clear filter, then selection", ca: "Neteja el filtre, després la selecció", es: "Limpia el filtro, luego la selección" } },
  { keys: "typing", what: { en: "Type-ahead: jump by name", ca: "Salt per nom en escriure", es: "Salto por nombre al escribir" } },
  { keys: "drag", what: { en: "Drag entries between panes (Ctrl+drop moves)", ca: "Arrossega elements entre panells (Ctrl+deixa mou)", es: "Arrastra elementos entre paneles (Ctrl+soltar mueve)" } },
  { keys: "Num+ / Num-", what: { en: "Expand / collapse a tree directory", ca: "Expandeix / col·lapsa una carpeta de l'arbre", es: "Expandir / colapsar una carpeta del árbol" } },
]

const KEYS_OPS: KeyRow[] = [
  { keys: "F5", what: { en: "Copy to the other pane", ca: "Copia a l'altre panell", es: "Copiar al otro panel" } },
  { keys: "F6", what: { en: "Move to the other pane (rename in place)", ca: "Mou a l'altre panell (reanomena al lloc)", es: "Mover al otro panel (renombrar en el sitio)" } },
  { keys: "F7", what: { en: "New folder", ca: "Nova carpeta", es: "Nueva carpeta" } },
  { keys: "F8 / Del", what: { en: "Delete (with confirmation)", ca: "Elimina (amb confirmació)", es: "Eliminar (con confirmación)" } },
  { keys: "F2", what: { en: "Rename the cursor entry", ca: "Reanomena l'element del cursor", es: "Renombrar el elemento del cursor" } },
  { keys: "Ctrl+C / X / V", what: { en: "Internal clipboard: copy / cut / paste", ca: "Portapapers intern: copia / retalla / enganxa", es: "Portapapeles interno: copiar / cortar / pegar" } },
  { keys: "right click", what: { en: "Context menu (open, edit, diff, shell…)", ca: "Menú contextual (obre, edita, diff, shell…)", es: "Menú contextual (abrir, editar, diff, shell…)" } },
  { keys: "Alt+S", what: { en: "Recursive size of the current folder", ca: "Mida recursiva de la carpeta actual", es: "Tamaño recursivo de la carpeta actual" } },
  { keys: "Ctrl+P", what: { en: "Pin the cursor file to the hotlist", ca: "Fixa el fitxer del cursor a la llista calenta", es: "Fijar el archivo del cursor a la lista caliente" } },
]

const KEYS_VIEW: KeyRow[] = [
  { keys: "F3", what: { en: "Quick view strip under the panes", ca: "Franja de vista ràpida sota els panells", es: "Franja de vista rápida bajo los paneles" } },
  { keys: "F4", what: { en: "Edit the cursor file (text viewer)", ca: "Edita el fitxer del cursor (visor de text)", es: "Editar el archivo del cursor (visor de texto)" } },
  { keys: "Ctrl+S", what: { en: "Save while editing", ca: "Desa mentre edites", es: "Guardar mientras editas" } },
  { keys: "Ctrl+F", what: { en: "Find inside the viewer/editor", ca: "Cerca dins del visor/editor", es: "Buscar dentro del visor/editor" } },
  { keys: "Ctrl+Shift+G", what: { en: "Content search panel", ca: "Panell de cerca de contingut", es: "Panel de búsqueda de contenido" } },
  { keys: "Ctrl+Shift+U", what: { en: "Quick open panel", ca: "Panell d'obertura ràpida", es: "Panel de apertura rápida" } },
  { keys: "Ctrl+Shift+E", what: { en: "Toggle the Files panel", ca: "Commuta el panell de fitxers", es: "Alternar el panel de archivos" } },
  { keys: "F1", what: { en: "This help", ca: "Aquesta ajuda", es: "Esta ayuda" } },
]

const KEYS_EDITOR: KeyRow[] = [
  { keys: "F4", what: { en: "Toggle edit mode (text & hex)", ca: "Commuta el mode edició (text i hex)", es: "Alternar modo edición (texto y hex)" } },
  { keys: "Ctrl+S", what: { en: "Save (mtime conflict guard)", ca: "Desa (guard de conflicte mtime)", es: "Guardar (guard de conflicto mtime)" } },
  { keys: "Ctrl+F", what: { en: "Find in the editor", ca: "Cerca a l'editor", es: "Buscar en el editor" } },
  { keys: "⇄", what: { en: "Find & replace in the draft", ca: "Cerca i reemplaça al borrador", es: "Buscar y reemplazar en el borrador" } },
  { keys: "↩", what: { en: "Revert unsaved changes", ca: "Reverteix canvis sense desar", es: "Revertir cambios sin guardar" } },
  { keys: "↗", what: { en: "Open in external editor", ca: "Obrir a l'editor extern", es: "Abrir en editor externo" } },
  { keys: "hex ✎", what: { en: "Edit bytes, apply and save", ca: "Edita bytes, aplica i desa", es: "Editar bytes, aplicar i guardar" } },
]

const SECTIONS: HelpSection[] = [
  {
    id: "nav",
    title: { en: "Panes & navigation", ca: "Panells i navegació", es: "Paneles y navegación" },
    keys: KEYS_NAV,
    text: {
      en: "Two independent panes with Total Commander-style columns (name, size, date), directories first, per-pane history, quick filter and git change markers. Drag the splitter to resize them.",
      ca: "Dos panells independents amb columnes estilo Total Commander (nom, mida, data), carpetes primer, historial per panell, filtre ràpid i marcadors de canvis git. Arrossega el divisor per redimensionar-los.",
      es: "Dos paneles independientes con columnas estilo Total Commander (nombre, tamaño, fecha), carpetas primero, historial por panel, filtro rápido y marcadores de cambios git. Arrastra el divisor para redimensionarlos.",
    },
  },
  {
    id: "ops",
    title: { en: "File operations", ca: "Operacions de fitxers", es: "Operaciones de archivos" },
    keys: KEYS_OPS,
    text: {
      en: "The toolbar above each pane repeats these actions as buttons. Delete is behind a confirmation dialog (recycle bin optional); the context menu adds shell actions (open with the default app, reveal in Explorer) and git diff.",
      ca: "La barra d'eines sobre cada panell repeteix aquestes accions com a botons. Eliminar va darrere d'un diàleg de confirmació (paperera opcional); el menú contextual afegeix accions shell (obre amb l'app per defecte, mostra a l'Explorador) i diff git.",
      es: "La barra de herramientas sobre cada panel repite estas acciones como botones. Eliminar va detrás de un diálogo de confirmación (papelera opcional); el menú contextual añade acciones shell (abrir con la app por defecto, mostrar en el Explorador) y diff git.",
    },
  },
  {
    id: "view",
    title: { en: "Viewers", ca: "Visors", es: "Visores" },
    keys: KEYS_VIEW,
    text: {
      en: "One viewer tab per file: code with Shiki highlighting and virtualized lines, Markdown (with TOC), image (zoom/rotate/EXIF, prev/next), CSV (sortable), JSON (collapsible + find), hex (virtualized + streaming) and PDF/audio/video.",
      ca: "Una pestanya de visor per fitxer: codi amb ressaltat Shiki i línies virtualitzades, Markdown (amb TOC), imatge (zoom/rota/EXIF, prev/next), CSV (ordre), JSON (col·lapsable + cerca), hex (virtualitzat + streaming) i PDF/àudio/vídeo.",
      es: "Una pestaña de visor por archivo: código con resaltado Shiki y líneas virtualizadas, Markdown (con TOC), imagen (zoom/rotar/EXIF, prev/next), CSV (ordenable), JSON (colapsable + buscar), hex (virtualizado + streaming) y PDF/audio/vídeo.",
    },
  },
  {
    id: "editor",
    title: { en: "Editor", ca: "Editor", es: "Editor" },
    keys: KEYS_EDITOR,
    text: {
      en: "F4 turns the text and hex viewers into editors. The text editor has find, find & replace, save with an mtime conflict guard, revert and an external-editor button; the hex editor edits bytes in place. Saving preserves encoding/BOM.",
      ca: "F4 converteix els visors de text i hex en editors. L'editor de text té cerca, cerca i reemplaça, desa amb guard de conflicte mtime, revertir i un botó d'editor extern; l'editor hex edita bytes al lloc. En desar es preserva l'encoding/BOM.",
      es: "F4 convierte los visores de texto y hex en editores. El editor de texto tiene buscar, buscar y reemplazar, guardar con guard de conflicto mtime, revertir y un botón de editor externo; el editor hex edita bytes en el sitio. Al guardar se preserva el encoding/BOM.",
    },
  },
  {
    id: "search",
    title: { en: "Search", ca: "Cerca", es: "Búsqueda" },
    text: {
      en: "Ctrl+Shift+G searches file contents (plain, regex, case-sensitive, glob) with per-file groups and previews; Ctrl+Shift+U fuzzy-searches project file names. The per-pane filter narrows the listing as you type.",
      ca: "Ctrl+Shift+G cerca el contingut dels fitxers (plana, regex, sensibilitat a majúscules, glob) amb grups per fitxer i previsualitzacions; Ctrl+Shift+U cerca difusa els noms dels fitxers del projecte. El filtre per panell estreula el llistat en escriure.",
      es: "Ctrl+Shift+G busca el contenido de los archivos (plano, regex, sensible a mayúsculas, glob) con grupos por archivo y previsualizaciones; Ctrl+Shift+U busca difusa los nombres de archivos del proyecto. El filtro por panel estrecha el listado al escribir.",
    },
  },
  {
    id: "git",
    title: { en: "Git", ca: "Git", es: "Git" },
    text: {
      en: "Changed files are marked in both panes (M modified, A added, D deleted, U untracked, R renamed). The context menu shows the unified diff against HEAD and can stage/unstage.",
      ca: "Els fitxers canviats es marquen als dos panells (M modificat, A afegit, D eliminat, U no seguit, R reanomenat). El menú contextual mostra el diff unificat contra HEAD i pot escenar/desescenar.",
      es: "Los archivos cambiados se marcan en ambos paneles (M modificado, A añadido, D eliminado, U no seguido, R renombrado). El menú contextual muestra el diff unificado contra HEAD y puede escalar/desescalar.",
    },
  },
  {
    id: "tools",
    title: { en: "Power tools", ca: "Eines potents", es: "Herramientas potentes" },
    keys: [
      { keys: "★", what: { en: "Hotlist: favorites, pinned and recent files", ca: "Llista calenta: preferits, fixats i recents", es: "Lista caliente: favoritos, fijados y recientes" } },
      { keys: "↶", what: { en: "Undo the last copy/move/rename/new-folder", ca: "Desfer l'última còpia/mou/reanomena/nova carpeta", es: "Deshacer la última copia/mover/renombrar/nueva carpeta" } },
      { keys: "⇆", what: { en: "Sync panes: the other pane follows navigation", ca: "Sincronitza panells: l'altre segueix la navegació", es: "Sincronizar paneles: el otro sigue la navegación" } },
      { keys: "⇄", what: { en: "Search & replace in the current directory", ca: "Cerca i reemplaça al directori actual", es: "Buscar y reemplazar en el directorio actual" } },
      { keys: "⧉ ♻ ⚙", what: { en: "Duplicates, recycle bin, prefs export/import", ca: "Duplicats, paperera, export/import de preferències", es: "Duplicados, papelera, export/import de preferencias" } },
      { keys: "right click", what: { en: "Batch rename, git stage/unstage, dir size, archives, open with…", ca: "Reanomenar en lote, git stage/unstage, mida de directori, arxius, obrir amb…", es: "Renombrar en lote, git stage/unstage, tamaño de directorio, archivos, abrir con…" } },
    ],
    text: {
      en: "The global toolbar above the panes holds the hotlist, undo, sync, auto-refresh, replace, duplicates, recycle bin and preferences tools. Tree mode adds ＋/－ toggles on directories.",
      ca: "La barra d'eines global sobre els panells conté la llista calenta, desfer, sincronització, refresc automàtic, reemplaçar, duplicats, paperera i preferències. El mode arbre afegeix ＋/－ a les carpetes.",
      es: "La barra de herramientas global sobre los paneles contiene la lista caliente, deshacer, sincronización, refresco automático, reemplazar, duplicados, papelera y preferencias. El modo árbol añade ＋/－ a las carpetas.",
    },
  },
  {
    id: "settings",
    title: { en: "Settings", ca: "Settings", es: "Settings" },
    text: {
      en: "Explorer's settings page: hidden files, recycle bin, external editor, home folder, font size, word wrap, auto-refresh and sync. Languages follow the app (English / Catalan / Spanish) and new locales can be added by developers.",
      ca: "La pàgina de settings de l'Explorador: fitxers ocults, paperera, editor extern, carpeta d'inici, mida de lletra, ajust de línia, refresc automàtic i sincronització. Els idiomes segueixen l'app (anglès / català / castellà) i altres desenvolupadors poden afegir idiomes.",
      es: "La página de settings del Explorador: archivos ocultos, papelera, editor externo, carpeta de inicio, tamaño de letra, ajuste de línea, refresco automático y sincronización. Los idiomas siguen la app (inglés / catalán / castellano) y otros desarrolladores pueden añadir idiomas.",
    },
  },
]

/** Floating help overlay: rendered inside the plugin's own DOM, above everything. */
export function HelpOverlay(props: { onClose: () => void }) {
  const ctx = usePlugin<typeof definition>()
  // Picks the closest shipped locale; falls back to English. Add locales in HELP_LOCALES.
  const lang = () => {
    const current = ctx.locale.locale().toLowerCase()
    if (current.startsWith("ca")) return "ca"
    if (current.startsWith("es")) return "es"
    return "en"
  }
  const [query, setQuery] = createSignal("")
  const [tocIndex, setTocIndex] = createSignal(0)
  let panel: HTMLDivElement | undefined

  onMount(() => {
    panel?.focus()
  })

  const sections = createMemo(() => {
    const text = query().trim().toLowerCase()
    if (!text) return SECTIONS
    return SECTIONS.filter((section) => {
      const haystack = [
        section.title.en,
        section.title.ca,
        section.text?.en ?? "",
        section.text?.ca ?? "",
        ...(section.keys ?? []).flatMap((row) => [row.keys, row.what.en, row.what.ca]),
      ]
        .join(" ")
        .toLowerCase()
      return haystack.includes(text)
    })
  })

  const refs = new Map<string, HTMLElement>()
  const jump = (id: string) => refs.get(id)?.scrollIntoView({ behavior: "smooth", block: "start" })

  // Window-level keys while the overlay is open: a click inside can blur the
  // panel root, so Escape must not depend on focus.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault()
      props.onClose()
      return
    }
    const target = event.target as HTMLElement | null
    if (target?.closest("input, textarea")) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      setTocIndex((value) => (value + (event.key === "ArrowDown" ? 1 : -1) + SECTIONS.length) % SECTIONS.length)
      return
    }
    if (event.key === "Enter") {
      event.preventDefault()
      jump(SECTIONS[tocIndex()].id)
    }
  }

  onMount(() => {
    window.addEventListener("keydown", onKeyDown, true)
  })
  onCleanup(() => {
    window.removeEventListener("keydown", onKeyDown, true)
  })

  return (
    <div
      class="exp-help-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) props.onClose()
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div ref={panel} class="exp-help" tabIndex={-1}>
        <div class="exp-help-side">
          <input
            class="exp-help-search"
            type="text"
            placeholder={ctx.t("help.search")}
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          <nav class="exp-help-toc">
            <For each={SECTIONS}>
              {(section, index) => (
                <button
                  type="button"
                  class="exp-help-toc-item"
                  classList={{ cursor: index() === tocIndex() }}
                  onClick={() => {
                    setTocIndex(index())
                    jump(section.id)
                  }}
                >
                  {section.title[lang()]}
                </button>
              )}
            </For>
          </nav>
        </div>
        <div class="exp-help-body">
          <For each={sections()}>
            {(section) => (
              <section
                class="exp-help-section"
                ref={(node) => {
                  refs.set(section.id, node)
                }}
              >
                <h2>{section.title[lang()]}</h2>
                <Show when={section.text}>
                  <p>{section.text![lang()]}</p>
                </Show>
                <Show when={section.keys}>
                  <table class="exp-help-keys">
                    <For each={section.keys!}>
                      {(row) => (
                        <tr>
                          <td>
                            <kbd>{row.keys}</kbd>
                          </td>
                          <td>{row.what[lang()]}</td>
                        </tr>
                      )}
                    </For>
                  </table>
                </Show>
              </section>
            )}
          </For>
          <Show when={sections().length === 0}>
            <p class="exp-help-empty">{ctx.t("help.empty")}</p>
          </Show>
        </div>
        <span class="exp-help-version">v{VERSION}</span>
        <button type="button" class="exp-help-close" onClick={() => props.onClose()}>
          ✕
        </button>
      </div>
    </div>
  )
}
