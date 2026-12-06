import { Rpc } from "@opencode/plugin/rpc"

/** Una entrada del sistema de fitxers, tal com la llista el servidor. */
export interface FsEntry {
  name: string
  /** Ruta absoluta. */
  path: string
  type: "file" | "directory"
  /** Comença per "." (convenció Unix); la GUI els pot filtrar. */
  hidden: boolean
}

/** Resultat del mètode RPC `fsList`. */
export interface FsListResult {
  entries: FsEntry[]
  /** Directori pare; "" quan no en té (arrel d'unitat o llista d'unitats). */
  parent: string
  /** Directori personal de l'usuari al servidor. */
  home: string
  /** La llista s'ha tallat pel límit d'entrades. */
  truncated: boolean
  /** Missatge d'error legible (directori no trobat, accés denegat…). */
  error?: string
}

/** Resultat del mètode RPC `fsStat`. */
export interface FsStatResult {
  size: number
  /** Última modificació, en ms des de l'època. */
  mtimeMs: number
  isFile: boolean
  isDirectory: boolean
  error?: string
}

/** Detalls d'una entrada (resultat del mètode `fsDetails`). */
export interface FsDetailsEntry {
  path: string
  size: number
  /** Última modificació, en ms des de l'època. */
  mtimeMs: number
  /** Creació, en ms des de l'època. */
  birthtimeMs: number
  /** Cert quan els bits d'escriptura són desactivats (Windows: atribut de només lectura). */
  readonly: boolean
  isFile: boolean
  isDirectory: boolean
  error?: string
}

/** Resultat del mètode RPC `fsDetails`. */
export interface FsDetailsResult {
  entries: FsDetailsEntry[]
}

/** Resultat del mètode RPC `fsReadText`. */
export interface FsReadTextResult {
  text: string
  /**
   * Codificació detectada: "utf-8", "utf-8-bom", "utf-16le", "utf-16be",
   * "windows-1252" o "binary" (el fitxer conté bytes NUL: no és text).
   */
  encoding: string
  /** Mida total del fitxer al disc. */
  size: number
  /** El fitxer és més gran que el que s'ha llegit (tall per `maxBytes`). */
  truncated: boolean
  error?: string
}

/** Resultat del mètode RPC `fsReadBytes`. */
export interface FsReadBytesResult {
  /** Bytes llegits, en base64. */
  data: string
  /** Mida total del fitxer al disc. */
  size: number
  /** Inici del tram llegit (inclòs). */
  start: number
  /** Fi del tram llegit (exclòs). */
  end: number
  /** Queden bytes per llegir després de `end`. */
  truncated: boolean
  error?: string
}

/**
 * Contracte RPC del plugin.
 *
 * - `openFile` (esdeveniment): la GUI obre un fitxer al panell lateral quan
 *   l'eina del servidor `open_file` ho demana.
 * - `fsList` (mètode): llista unitats o entrades d'un directori absolut del
 *   disc, per a l'explorador general del sistema de fitxers.
 * - `fsStat`, `fsReadText`, `fsReadBytes` (mètodes): informació i contingut
 *   de fitxers qualsevol del disc, per als visualitzadors del panell.
 * - `fsDetails` (mètode): metadades de diversos camins (mida, dates, atributs),
 *   per a la vista de detalls de l'explorador.
 */
export const PersonalTools = Rpc.define({
  id: "personal-tools",
  methods: {
    fsList: {
      input: {
        type: "object",
        properties: {
          /** Ruta absoluta; "" returns la llista d'unitats (Windows) o l'arrel (d'altres). */
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          entries: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                path: { type: "string" },
                type: { type: "string", enum: ["file", "directory"] },
                hidden: { type: "boolean" },
              },
              required: ["name", "path", "type", "hidden"],
              additionalProperties: false,
            },
          },
          parent: { type: "string" },
          home: { type: "string" },
          truncated: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["entries", "parent", "home", "truncated"],
        additionalProperties: false,
      },
    },
    fsStat: {
      input: {
        type: "object",
        properties: {
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          size: { type: "number" },
          mtimeMs: { type: "number" },
          isFile: { type: "boolean" },
          isDirectory: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["size", "mtimeMs", "isFile", "isDirectory"],
        additionalProperties: false,
      },
    },
    fsDetails: {
      input: {
        type: "object",
        properties: {
          /** Rutes absolutes a estatitzar (fins a 2000). */
          paths: {
            type: "array",
            items: { type: "string" },
          },
        },
        required: ["paths"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          entries: {
            type: "array",
            items: {
              type: "object",
              properties: {
                path: { type: "string" },
                size: { type: "number" },
                mtimeMs: { type: "number" },
                birthtimeMs: { type: "number" },
                readonly: { type: "boolean" },
                isFile: { type: "boolean" },
                isDirectory: { type: "boolean" },
                error: { type: "string" },
              },
              required: ["path", "size", "mtimeMs", "birthtimeMs", "readonly", "isFile", "isDirectory"],
              additionalProperties: false,
            },
          },
        },
        required: ["entries"],
        additionalProperties: false,
      },
    },
    fsReadText: {
      input: {
        type: "object",
        properties: {
          path: { type: "string" },
          /** Límit de bytes a llegir (per defecte 2 MiB, màxim 16 MiB). */
          maxBytes: { type: "number" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          text: { type: "string" },
          encoding: { type: "string" },
          size: { type: "number" },
          truncated: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["text", "encoding", "size", "truncated"],
        additionalProperties: false,
      },
    },
    fsReadBytes: {
      input: {
        type: "object",
        properties: {
          path: { type: "string" },
          /** Desplaçament en bytes (per defecte 0). */
          offset: { type: "number" },
          /** Bytes a llegir (per defecte 256 KiB, màxim 16 MiB). */
          maxBytes: { type: "number" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          data: { type: "string" },
          size: { type: "number" },
          start: { type: "number" },
          end: { type: "number" },
          truncated: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["data", "size", "start", "end", "truncated"],
        additionalProperties: false,
      },
    },
  },
  events: {
    openFile: {
      schema: {
        type: "object",
        properties: {
          /** Ruta relativa al directori de treball de la sessió, amb separadors "/". */
          path: { type: "string" },
          /** Directori absolut de la sessió que va demanar l'obertura. */
          directory: { type: "string" },
          /** Id de la sessió que va demanar l'obertura. */
          sessionID: { type: "string" },
          /** Línia (base 1) on focusar en obrir el fitxer; opcional. */
          line: { type: "number" },
        },
        required: ["path", "directory", "sessionID"],
        additionalProperties: false,
      },
    },
  },
})
