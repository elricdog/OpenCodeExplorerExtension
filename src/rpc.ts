import { Rpc } from "@opencode/plugin/rpc"

/** An entry of the file system, as listed by the server. */
export interface FsEntry {
  name: string
  /** Absolute path. */
  path: string
  type: "file" | "directory"
  /** Starts with "." (Unix convention); the GUI can filter them. */
  hidden: boolean
}

/** Result of the `fsList` RPC method. */
export interface FsListResult {
  entries: FsEntry[]
  /** Parent directory; "" when it has none (drive root or drive list). */
  parent: string
  /** The server user's home folder. */
  home: string
  /** The listing was cut at the entry limit. */
  truncated: boolean
  /** Readable error message (directory not found, access denied…). */
  error?: string
}

/** Result of the `fsStat` RPC method. */
export interface FsStatResult {
  size: number
  /** Last modification, in ms since the epoch. */
  mtimeMs: number
  isFile: boolean
  isDirectory: boolean
  error?: string
}

/** Result of the `fsReadText` RPC method. */
export interface FsReadTextResult {
  text: string
  /**
   * Detected encoding: "utf-8", "utf-8-bom", "utf-16le", "utf-16be",
   * "windows-1252" or "binary" (the file contains NUL bytes: not text).
   */
  encoding: string
  /** Total size of the file on disk. */
  size: number
  /** The file is larger than what was read (cut at `maxBytes`). */
  truncated: boolean
  error?: string
}

/** Result of the `fsReadBytes` RPC method. */
export interface FsReadBytesResult {
  /** Bytes read, in base64. */
  data: string
  /** Total size of the file on disk. */
  size: number
  /** Start of the read chunk (inclusive). */
  start: number
  /** End of the read chunk (exclusive). */
  end: number
  error?: string
}

/** Details of one entry (result of the `fsDetails` method). */
export interface FsDetailsEntry {
  path: string
  size: number
  /** Last modification, in ms since the epoch. */
  mtimeMs: number
  /** Creation, in ms since the epoch. */
  birthtimeMs: number
  /** True when the write bits are off (Windows: read-only attribute). */
  readonly: boolean
  isFile: boolean
  isDirectory: boolean
  error?: string
}

/** Result of the `fsDetails` RPC method. */
export interface FsDetailsResult {
  entries: FsDetailsEntry[]
}

/** Result of one item in a batch operation (`fsCopy`, `fsMove`, `fsDelete`). */
export interface FsOpItemResult {
  /** Source path the item refers to. */
  path: string
  ok: boolean
  error?: string
}

/** Result of a batch file operation. */
export interface FsOpResult {
  results: FsOpItemResult[]
  error?: string
}

/**
 * RPC contract of the explorer plugin.
 *
 * Methods:
 * - `fsList`: drive list (Windows) or entries of an absolute directory.
 * - `fsStat`: size, modification time and type of a path.
 * - `fsReadText`: text with encoding detection (BOM, strict UTF-8, windows-1252 fallback).
 * - `fsReadBytes`: base64 byte chunk with offset and limit (images, binaries, media).
 * - `fsMkdir`: create a directory.
 * - `fsRename`: rename a file or directory in place.
 * - `fsDelete`: delete files and directories (the GUI always confirms first).
 * - `fsCopy` / `fsMove`: batch copy or move of files and directories.
 *
 * Events:
 * - `openFile`: the agent asks the GUI to open a project file in the viewer panel.
 */
export const Explorer = Rpc.define({
  id: "explorer",
  methods: {
    fsList: {
      input: {
        type: "object",
        properties: {
          /** Absolute path; "" returns the drive list (Windows) or the root. */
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
    fsReadText: {
      input: {
        type: "object",
        properties: {
          path: { type: "string" },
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
          offset: { type: "number" },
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
          error: { type: "string" },
        },
        required: ["data", "size", "start", "end"],
        additionalProperties: false,
      },
    },
    fsDetails: {
      input: {
        type: "object",
        properties: {
          /** Absolute paths to stat (batch). */
          paths: { type: "array", items: { type: "string" } },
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
    fsMkdir: {
      input: {
        type: "object",
        properties: {
          /** Absolute path of the directory to create. */
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    fsRename: {
      input: {
        type: "object",
        properties: {
          /** Absolute path of the file or directory to rename. */
          path: { type: "string" },
          /** New name (not a path). */
          newName: { type: "string" },
        },
        required: ["path", "newName"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          newPath: { type: "string" },
          error: { type: "string" },
        },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    fsDelete: {
      input: {
        type: "object",
        properties: {
          /** Absolute paths to delete (files and directories, recursive). */
          paths: { type: "array", items: { type: "string" } },
        },
        required: ["paths"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          results: {
            type: "array",
            items: {
              type: "object",
              properties: {
                path: { type: "string" },
                ok: { type: "boolean" },
                error: { type: "string" },
              },
              required: ["path", "ok"],
              additionalProperties: false,
            },
          },
          error: { type: "string" },
        },
        required: ["results"],
        additionalProperties: false,
      },
    },
    fsCopy: {
      input: {
        type: "object",
        properties: {
          /** Absolute paths to copy. */
          sources: { type: "array", items: { type: "string" } },
          /** Absolute destination directory. */
          destDir: { type: "string" },
          /** Replace existing destinations (default false: report a collision). */
          overwrite: { type: "boolean" },
        },
        required: ["sources", "destDir"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          results: {
            type: "array",
            items: {
              type: "object",
              properties: {
                path: { type: "string" },
                ok: { type: "boolean" },
                error: { type: "string" },
              },
              required: ["path", "ok"],
              additionalProperties: false,
            },
          },
          error: { type: "string" },
        },
        required: ["results"],
        additionalProperties: false,
      },
    },
    fsMove: {
      input: {
        type: "object",
        properties: {
          /** Absolute paths to move. */
          sources: { type: "array", items: { type: "string" } },
          /** Absolute destination directory. */
          destDir: { type: "string" },
          /** Replace existing destinations (default false: report a collision). */
          overwrite: { type: "boolean" },
        },
        required: ["sources", "destDir"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          results: {
            type: "array",
            items: {
              type: "object",
              properties: {
                path: { type: "string" },
                ok: { type: "boolean" },
                error: { type: "string" },
              },
              required: ["path", "ok"],
              additionalProperties: false,
            },
          },
          error: { type: "string" },
        },
        required: ["results"],
        additionalProperties: false,
      },
    },
  },
  events: {
    openFile: {
      schema: {
        type: "object",
        properties: {
          /** Path relative to the session's working directory, with "/" separators. */
          path: { type: "string" },
          /** Absolute directory of the session that asked for the opening. */
          directory: { type: "string" },
          /** Id of the session that asked for the opening. */
          sessionID: { type: "string" },
          /** Line (1-based) to focus when opening; optional. */
          line: { type: "number" },
        },
        required: ["path", "directory", "sessionID"],
        additionalProperties: false,
      },
    },
  },
})