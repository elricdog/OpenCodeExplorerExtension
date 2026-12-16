/** Release history, newest first. Append a new entry with each release. */
export interface ChangelogEntry {
  version: string
  date: string
  notes: string[]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "2.1.0",
    date: "2026-12-16",
    notes: [
      "Refresc instantani dels panells amb fs.watch (esdeveniment fsChanged) quan auto-refresh és actiu.",
      "Intercanviar panells (Ctrl+U i botó ⇋).",
      "Filtre glob opcional al panell (botó .*).",
      "Marcadors de dreceres (symlinks) amb ↪ al llistat.",
      "Undo de supressions fetes amb paperera (recycleUndo).",
      "Fix: el doble clic només crea carpeta dins del llistat.",
    ],
  },
  {
    version: "2.0.1",
    date: "2026-12-14",
    notes: [
      "La fila «..» puja amb doble clic; un clic la posa en focus.",
      "El doble clic a la fila «..» ja no obre el diàleg de crear carpeta.",
    ],
  },
  {
    version: "2.0.0",
    date: "2026-12-14",
    notes: [
      "Versió final: els fitxers s'obren al visor natiu d'OpenCode (F3, doble clic i open_file); s'ha eliminat el preview intern del plugin.",
      "F4 obre el fitxer amb software extern (editor configurat o diàleg «Obrir amb»).",
      "Icones de colors per categoria de fitxer.",
      "Log detallat a fitxer (%TEMP%/opencode/opencode-explorer.log) per a diagnòstic.",
      "Refactorització en profunditat: servidor modularitzat, menú contextual i tecles extrets; bundle de 2,8 MB a 130 kB.",
    ],
  },
  {
    version: "1.3.3",
    date: "2026-12-14",
    notes: [
      "Boto d'ajuda unic a la cantonada superior dreta, al costat de la versió.",
      "Boto de changelog amb l'historial de versions desde la primera.",
    ],
  },
  {
    version: "1.3.2",
    date: "2026-12-14",
    notes: [
      "Navegació d'arxius zip/rar com a carpetes (indicador + password amb sessió de 60 min).",
      "Versió del plugin a la cantonada superior dreta amb badge de «versió nova».",
      "Auto-actualització: el servidor fa pull de main cada 5 min; toast de reinici.",
    ],
  },
  {
    version: "1.3.1",
    date: "2026-12-14",
    notes: [
      "Visors PDF/taula/imatge més pràctics: nom del fitxer, obrir extern, zebra.",
      "Imatge: flip H/V, presentació, copiar al portapapers, dreceres de teclat.",
    ],
  },
  {
    version: "1.3.0",
    date: "2026-12-14",
    notes: [
      "Instal·lador en una comanda (install.ps1 / install.sh) + instrucció per a IA.",
      "Barra d'ajudes de teclat a l'estil Total Commander (F1–F9) com a botons.",
      "Fila «..» a dalt de cada panell, navegable amb teclat.",
      "Font monoespaiada, icones per extensió, columna d'atributs opcional.",
      "Navegació a unitats de xarxa (UNC).",
    ],
  },
  {
    version: "1.2.0",
    date: "2026-12-13",
    notes: ["Ajuda ampliada (totes les capacitats de l'editor) i multidioma ca/es/en."],
  },
  {
    version: "1.1.0",
    date: "2026-12-12",
    notes: ["Visors (codi/Markdown/imatge/CSV/JSON/hex), eines (duplicats, paperera, arxius), git, acessibilitat."],
  },
  {
    version: "0.9.0",
    date: "2026-12-10",
    notes: ["Operacions de fitxers (F5–F8), menú contextual, cercle de portapapers intern."],
  },
  {
    version: "0.6.0",
    date: "2026-12-08",
    notes: ["Primera versió: gestor dual-panell, navegació, visors bàsics."],
  },
]