import { Rpc } from "@opencode/plugin/rpc"

/** An entry of the file system, as listed by the server. */
export interface FsEntry {
  name: string
  /** Absolute path. */
  path: string
  type: "file" | "directory"
  /** Starts with "." (Unix convention); the GUI can filter them. */
  hidden: boolean
  /** Tree-mode indentation level; undefined in flat listings. */
  depth?: number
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

/** One content-search match. */
export interface SearchMatch {
  /** Absolute path of the file. */
  path: string
  /** Path relative to the searched directory, with "/" separators. */
  relative: string
  /** 1-based line number. */
  line: number
  /** 1-based column of the match. */
  column: number
  /** Line preview (truncated). */
  text: string
  /** Match span inside the preview. */
  matchStart: number
  matchEnd: number
}

/** Result of the `searchInFiles` RPC method. */
export interface SearchInFilesResult {
  results: SearchMatch[]
  /** Files scanned. */
  scanned: number
  /** The walk or the result limit was reached. */
  truncated: boolean
  error?: string
}

/** Result of the `projectFiles` RPC method (flat file list for quick open). */
export interface ProjectFilesResult {
  /** Paths relative to the directory, with "/" separators. */
  files: string[]
  truncated: boolean
  error?: string
}

/** One git change in the working tree. */
export interface GitChange {
  /** Absolute path of the changed file (repository root resolved). */
  path: string
  status: "added" | "modified" | "deleted" | "untracked" | "renamed"
}

/** Result of the `gitStatus` RPC method. */
export interface GitStatusResult {
  changes: GitChange[]
  error?: string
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
                depth: { type: "number" },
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
    searchInFiles: {
      input: {
        type: "object",
        properties: {
          query: { type: "string" },
          directory: { type: "string" },
          isRegex: { type: "boolean" },
          caseSensitive: { type: "boolean" },
          maxResults: { type: "number" },
          /** Optional glob over the relative path (e.g. "*.ts"). */
          glob: { type: "string" },
        },
        required: ["query", "directory"],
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
                relative: { type: "string" },
                line: { type: "number" },
                column: { type: "number" },
                text: { type: "string" },
                matchStart: { type: "number" },
                matchEnd: { type: "number" },
              },
              required: ["path", "relative", "line", "column", "text", "matchStart", "matchEnd"],
              additionalProperties: false,
            },
          },
          scanned: { type: "number" },
          truncated: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["results", "scanned", "truncated"],
        additionalProperties: false,
      },
    },
    projectFiles: {
      input: {
        type: "object",
        properties: {
          directory: { type: "string" },
          maxFiles: { type: "number" },
        },
        required: ["directory"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          files: { type: "array", items: { type: "string" } },
          truncated: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["files", "truncated"],
        additionalProperties: false,
      },
    },
    gitStatus: {
      input: {
        type: "object",
        properties: {
          directory: { type: "string" },
        },
        required: ["directory"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          changes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                path: { type: "string" },
                status: { type: "string", enum: ["added", "modified", "deleted", "untracked", "renamed"] },
              },
              required: ["path", "status"],
              additionalProperties: false,
            },
          },
          error: { type: "string" },
        },
        required: ["changes"],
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
    fsWriteText: {
      input: {
        type: "object",
        properties: {
          /** Absolute path of the file to write. */
          path: { type: "string" },
          /** Full text content. */
          text: { type: "string" },
          /** Encoding to write with; one of utf-8, utf-8-bom, utf-16le, utf-16be. */
          encoding: { type: "string" },
          /** Refuse to write when the file changed since this mtime (conflict guard). */
          expectedMtimeMs: { type: "number" },
        },
        required: ["path", "text"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, error: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    fsWriteBytes: {
      input: {
        type: "object",
        properties: {
          /** Absolute path of the file to write. */
          path: { type: "string" },
          /** Offset of the chunk inside the file. */
          offset: { type: "number" },
          /** Bytes to write, in base64; must fit inside the current file size. */
          data: { type: "string" },
          /** Refuse to write when the file changed since this mtime (conflict guard). */
          expectedMtimeMs: { type: "number" },
        },
        required: ["path", "offset", "data"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, error: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    gitDiff: {
      input: {
        type: "object",
        properties: {
          /** Absolute path of the file to diff against HEAD (untracked: against an empty file). */
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { diff: { type: "string" }, error: { type: "string" } },
        required: ["diff"],
        additionalProperties: false,
      },
    },
    shellOpen: {
      input: {
        type: "object",
        properties: {
          /** Absolute path to open with the desktop's default application. */
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, error: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    showInExplorer: {
      input: {
        type: "object",
        properties: {
          /** Absolute path to reveal in the file manager (Windows Explorer). */
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, error: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    diskFree: {
      input: {
        type: "object",
        properties: {
          /** Absolute path whose drive (or filesystem) free space is reported. */
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          free: { type: "number" },
          total: { type: "number" },
          error: { type: "string" },
        },
        required: ["free", "total"],
        additionalProperties: false,
      },
    },
    recycle: {
      input: {
        type: "object",
        properties: {
          /** Absolute paths to send to the recycle bin (Windows) or trash. */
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
              properties: { path: { type: "string" }, ok: { type: "boolean" }, error: { type: "string" } },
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
    openInEditor: {
      input: {
        type: "object",
        properties: {
          /** Absolute path of the file to edit. */
          path: { type: "string" },
          /** Editor command (from preferences); defaults to "code". */
          editor: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, error: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    replaceInFiles: {
      input: {
        type: "object",
        properties: {
          query: { type: "string" },
          replacement: { type: "string" },
          directory: { type: "string" },
          isRegex: { type: "boolean" },
          caseSensitive: { type: "boolean" },
          /** false (default): preview only; true: write the files. */
          apply: { type: "boolean" },
          /** Keep a .bak copy of each written file. */
          backup: { type: "boolean" },
          maxResults: { type: "number" },
        },
        required: ["query", "directory"],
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
                relative: { type: "string" },
                count: { type: "number" },
                preview: { type: "array", items: { type: "string" } },
              },
              required: ["path", "relative", "count", "preview"],
              additionalProperties: false,
            },
          },
          scanned: { type: "number" },
          truncated: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["results", "scanned", "truncated"],
        additionalProperties: false,
      },
    },
    dirSize: {
      input: {
        type: "object",
        properties: {
          /** Absolute directory to measure recursively. */
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          size: { type: "number" },
          files: { type: "number" },
          truncated: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["size", "files", "truncated"],
        additionalProperties: false,
      },
    },
    findDuplicates: {
      input: {
        type: "object",
        properties: {
          /** Absolute directory to scan. */
          directory: { type: "string" },
        },
        required: ["directory"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          groups: {
            type: "array",
            items: {
              type: "object",
              properties: {
                hash: { type: "string" },
                size: { type: "number" },
                paths: { type: "array", items: { type: "string" } },
              },
              required: ["hash", "size", "paths"],
              additionalProperties: false,
            },
          },
          scanned: { type: "number" },
          truncated: { type: "boolean" },
          error: { type: "string" },
        },
        required: ["groups", "scanned", "truncated"],
        additionalProperties: false,
      },
    },
    archiveList: {
      input: {
        type: "object",
        properties: {
          /** Absolute path of the zip/tar archive. */
          path: { type: "string" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          entries: { type: "array", items: { type: "string" } },
          error: { type: "string" },
        },
        required: ["entries"],
        additionalProperties: false,
      },
    },
    archiveExtract: {
      input: {
        type: "object",
        properties: {
          /** Absolute path of the zip/tar archive. */
          path: { type: "string" },
          /** Absolute destination directory. */
          destDir: { type: "string" },
        },
        required: ["path", "destDir"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, error: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    gitStage: {
      input: {
        type: "object",
        properties: {
          /** Repository directory (or a path inside it). */
          directory: { type: "string" },
          /** Paths to stage or unstage. */
          paths: { type: "array", items: { type: "string" } },
          /** true: git add; false: git reset HEAD. */
          stage: { type: "boolean" },
        },
        required: ["directory", "paths", "stage"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, error: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    recycleRestore: {
      input: {
        type: "object",
        properties: {
          /** Name of the item inside the recycle bin. */
          name: { type: "string" },
        },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, error: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    recycleList: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          entries: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                size: { type: "number" },
                deletedOn: { type: "string" },
              },
              required: ["name", "size", "deletedOn"],
              additionalProperties: false,
            },
          },
          error: { type: "string" },
        },
        required: ["entries"],
        additionalProperties: false,
      },
    },
    fsTree: {
      input: {
        type: "object",
        properties: {
          /** Absolute directory to list as a tree. */
          path: { type: "string" },
          /** Maximum depth (1-4, default 2). */
          depth: { type: "number" },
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
                depth: { type: "number" },
              },
              required: ["name", "path", "type", "hidden", "depth"],
              additionalProperties: false,
            },
          },
          error: { type: "string" },
        },
        required: ["entries"],
        additionalProperties: false,
      },
    },
    checkUpdate: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          behind: { type: "number" },
          justUpdated: { type: "boolean" },
          autoUpdate: { type: "boolean" },
          version: { type: "string" },
        },
        required: ["behind", "justUpdated", "autoUpdate", "version"],
        additionalProperties: false,
      },
    },
    applyUpdate: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          updated: { type: "boolean" },
          behind: { type: "number" },
          message: { type: "string" },
        },
        required: ["ok", "updated", "behind"],
        additionalProperties: false,
      },
    },
    setAutoUpdate: {
      input: {
        type: "object",
        properties: { enabled: { type: "boolean" } },
        required: ["enabled"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, autoUpdate: { type: "boolean" } },
        required: ["ok", "autoUpdate"],
        additionalProperties: false,
      },
    },
    setArchivePassword: {
      input: {
        type: "object",
        properties: { archive: { type: "string" }, password: { type: "string" } },
        required: ["archive", "password"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    archiveAdd: {
      input: {
        type: "object",
        properties: { archive: { type: "string" }, source: { type: "string" } },
        required: ["archive", "source"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, message: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
    archiveRemove: {
      input: {
        type: "object",
        properties: { archive: { type: "string" }, inner: { type: "string" } },
        required: ["archive", "inner"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { ok: { type: "boolean" }, message: { type: "string" } },
        required: ["ok"],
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