import { Plugin } from "@opencode/plugin"
import { promises as fs } from "node:fs"
import path from "node:path"
import { Explorer } from "./rpc.js"
import {
  archiveExtractImpl,
  archiveListImpl,
  dirSizeImpl,
  findDuplicatesImpl,
  fsTreeImpl,
  gitStageImpl,
  recycleListImpl,
  recycleRestoreImpl,
  replaceInFilesImpl,
} from "./server-ops.js"
import {
  batchTransfer,
  deleteEntries,
  detailsForPaths,
  listDirectory,
  makeDirectory,
  readBytesFile,
  readTextFile,
  renameEntry,
  statFile,
} from "./server-fs.js"
import { writeBytesFile, writeTextFile } from "./server-write.js"
import { gitDiffImpl, gitStatusImpl } from "./server-git.js"
import { diskFreeImpl, openInEditorImpl, recycleEntries, recycleUndoImpl, shellOpenImpl, showInExplorerImpl } from "./server-desktop.js"
import { MAX_TREE_DEPTH_DEFAULT, MAX_TREE_DEPTH_LIMIT, buildTree, relativeInside } from "./server-project.js"
import { toSlashPath } from "./server-common.js"
import { applyUpdate, behindCount, localVersion } from "./update.js"
import { logLine } from "./log.js"
import { unwatchAll, unwatchDirectory, watchDirectory } from "./server-watch.js"
import { archiveAdd as archiveAddImpl, archiveRemove as archiveRemoveImpl, rememberPassword } from "./archive.js"

export default Plugin.define({
  id: "explorer",
  async setup(ctx) {
    // Auto-update state: the timer pulls silently; the GUI is told to restart.
    let justUpdated = false
    let autoUpdateEnabled = true
    let emitFsChanged: ((directory: string) => void) | undefined
    logLine("server", `explorer ${localVersion()} started (${process.platform})`)
    // RPC registration: `fsList` powers the dual-pane file manager; `fsStat`,
    // `fsReadText` and `fsReadBytes` feed the plugin's file viewers; the
    // `openFile` event lets the agent open a project file in the viewer panel.
    const handlers = {
      fsList: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return listDirectory(requested ?? "")
      },
      fsStat: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return statFile(requested ?? "")
      },
      fsReadText: async (input: unknown) => {
        const { path: requested, maxBytes } = (input ?? {}) as { path?: string; maxBytes?: number }
        return readTextFile(requested ?? "", maxBytes)
      },
      fsReadBytes: async (input: unknown) => {
        const { path: requested, offset, maxBytes } = (input ?? {}) as {
          path?: string
          offset?: number
          maxBytes?: number
        }
        return readBytesFile(requested ?? "", offset, maxBytes)
      },
      fsDetails: async (input: unknown) => {
        const { paths } = (input ?? {}) as { paths?: string[] }
        return detailsForPaths(Array.isArray(paths) ? paths : [])
      },
      fsMkdir: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return makeDirectory(requested ?? "")
      },
      fsRename: async (input: unknown) => {
        const { path: requested, newName } = (input ?? {}) as { path?: string; newName?: string }
        return renameEntry(requested ?? "", newName ?? "")
      },
      fsDelete: async (input: unknown) => {
        const { paths } = (input ?? {}) as { paths?: string[] }
        return deleteEntries(Array.isArray(paths) ? paths : [])
      },
      fsCopy: async (input: unknown) => {
        const { sources, destDir, overwrite } = (input ?? {}) as {
          sources?: string[]
          destDir?: string
          overwrite?: boolean
        }
        return batchTransfer(Array.isArray(sources) ? sources : [], destDir ?? "", overwrite === true, false)
      },
      fsMove: async (input: unknown) => {
        const { sources, destDir, overwrite } = (input ?? {}) as {
          sources?: string[]
          destDir?: string
          overwrite?: boolean
        }
        return batchTransfer(Array.isArray(sources) ? sources : [], destDir ?? "", overwrite === true, true)
      },
      fsWriteText: async (input: unknown) => {
        const { path: requested, text, encoding, expectedMtimeMs } = (input ?? {}) as {
          path?: string
          text?: string
          encoding?: string
          expectedMtimeMs?: number
        }
        return writeTextFile(requested ?? "", text ?? "", encoding, expectedMtimeMs)
      },
      fsWriteBytes: async (input: unknown) => {
        const { path: requested, offset, data, expectedMtimeMs } = (input ?? {}) as {
          path?: string
          offset?: number
          data?: string
          expectedMtimeMs?: number
        }
        return writeBytesFile(requested ?? "", offset ?? 0, data ?? "", expectedMtimeMs)
      },
      gitDiff: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return gitDiffImpl(requested ?? "")
      },
      shellOpen: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return shellOpenImpl(requested ?? "")
      },
      showInExplorer: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return showInExplorerImpl(requested ?? "")
      },
      diskFree: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return diskFreeImpl(requested ?? "")
      },
      recycle: async (input: unknown) => {
        const { paths } = (input ?? {}) as { paths?: string[] }
        return recycleEntries(Array.isArray(paths) ? paths : [])
      },
      recycleUndo: async (input: unknown) => {
        const { paths } = (input ?? {}) as { paths?: string[] }
        return recycleUndoImpl(Array.isArray(paths) ? paths : [])
      },
      openInEditor: async (input: unknown) => {
        const { path: requested, editor } = (input ?? {}) as { path?: string; editor?: string }
        return openInEditorImpl(requested ?? "", editor)
      },
      gitStatus: async (input: unknown) => {
        const { directory } = (input ?? {}) as { directory?: string }
        return gitStatusImpl(directory ?? "")
      },
      replaceInFiles: async (input: unknown) => {
        const { query, replacement, directory, isRegex, caseSensitive, apply, backup, maxResults } = (input ?? {}) as {
          query?: string
          replacement?: string
          directory?: string
          isRegex?: boolean
          caseSensitive?: boolean
          apply?: boolean
          backup?: boolean
          maxResults?: number
        }
        return replaceInFilesImpl({ query, replacement, directory, isRegex, caseSensitive, apply, backup, maxResults })
      },
      dirSize: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return dirSizeImpl(requested ?? "")
      },
      findDuplicates: async (input: unknown) => {
        const { directory } = (input ?? {}) as { directory?: string }
        return findDuplicatesImpl(directory ?? "")
      },
      archiveList: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        return archiveListImpl(requested ?? "")
      },
      archiveExtract: async (input: unknown) => {
        const { path: requested, destDir } = (input ?? {}) as { path?: string; destDir?: string }
        return archiveExtractImpl(requested ?? "", destDir ?? "")
      },
      gitStage: async (input: unknown) => {
        const { directory, paths, stage } = (input ?? {}) as { directory?: string; paths?: string[]; stage?: boolean }
        return gitStageImpl(directory ?? "", Array.isArray(paths) ? paths : [], stage === true)
      },
      recycleList: async () => recycleListImpl(),
      recycleRestore: async (input: unknown) => {
        const { name } = (input ?? {}) as { name?: string }
        return recycleRestoreImpl(name ?? "")
      },
      fsTree: async (input: unknown) => {
        const { path: requested, depth } = (input ?? {}) as { path?: string; depth?: number }
        return fsTreeImpl(requested ?? "", depth)
      },
      fsWatch: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        if (requested && emitFsChanged) watchDirectory(requested, emitFsChanged)
        return { ok: true }
      },
      fsUnwatch: async (input: unknown) => {
        const { path: requested } = (input ?? {}) as { path?: string }
        if (requested) unwatchDirectory(requested)
        else unwatchAll()
        return { ok: true }
      },
      checkUpdate: async () => ({
        behind: await behindCount(),
        justUpdated,
        autoUpdate: autoUpdateEnabled,
        version: localVersion(),
      }),
      applyUpdate: async () => {
        const result = await applyUpdate()
        if (result.updated) justUpdated = true
        return result
      },
      setAutoUpdate: async (input: unknown) => {
        const { enabled } = (input ?? {}) as { enabled?: boolean }
        autoUpdateEnabled = enabled === true
        return { ok: true, autoUpdate: autoUpdateEnabled }
      },
      setArchivePassword: async (input: unknown) => {
        const { archive, password } = (input ?? {}) as { archive?: string; password?: string }
        if (archive && password) rememberPassword(archive, password)
        return { ok: true }
      },
      archiveAdd: async (input: unknown) => {
        const { archive, source } = (input ?? {}) as { archive?: string; source?: string }
        return archiveAddImpl(archive ?? "", source ?? "")
      },
      archiveRemove: async (input: unknown) => {
        const { archive, inner } = (input ?? {}) as { archive?: string; inner?: string }
        return archiveRemoveImpl(archive ?? "", inner ?? "")
      },
      log: async (input: unknown) => {
        const { scope, message, data } = (input ?? {}) as { scope?: string; message?: string; data?: string }
        logLine(scope ?? "gui", message ?? "", data)
        return { ok: true }
      },
    }

    // Log every RPC entry and failure to the log file.
    const registration = await ctx.rpc.register(
      Explorer,
      Object.fromEntries(
        Object.entries(handlers).map(([name, fn]) => [
          name,
          async (input: unknown) => {
            logLine("rpc", `-> ${name}`, input)
            try {
              return await (fn as (input: unknown) => Promise<unknown>)(input)
            } catch (error) {
              logLine("rpc", `!! ${name}`, error)
              throw error
            }
          },
        ]),
      ) as never,
    )
    emitFsChanged = (directory) => void registration.events.emit("fsChanged", { directory })

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "project_tree",
        description:
          "Show a compact tree of the project directory (folders first, with a maximum depth). " +
          "Use it for a quick view of the project structure instead of repeated `ls` calls. " +
          "Omits node_modules, .git, dist and similar.",
        input: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Directory relative to the project root (defaults to the root).",
            },
            depth: {
              type: "number",
              description: "Maximum tree depth (default 3, max 8).",
            },
          },
          required: [],
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input, context) => {
          const { path: relativePath, depth } = (input ?? {}) as { path?: string; depth?: number }
          let root: string = ctx.location.directory
          try {
            const session = await ctx.session.get({ sessionID: context.sessionID })
            root = session.location.directory
          } catch {
            // The session may be gone; fall back to the plugin location.
          }

          const target = path.resolve(root, relativePath ?? "")
          if (relativeInside(root, target) === null && path.resolve(target) !== path.resolve(root)) {
            return { content: "Error: the path is outside the project." }
          }

          const maxDepth = Math.min(Math.max(Math.trunc(depth ?? MAX_TREE_DEPTH_DEFAULT), 1), MAX_TREE_DEPTH_LIMIT)
          const relativeTarget = relativeInside(root, target) ?? ""
          const tree = await buildTree(root, relativeTarget, maxDepth)
          const header = relativeTarget ? `${toSlashPath(relativeTarget)}/` : `${path.basename(root)}/`
          return { content: tree ? `${header}\n${tree}` : header }
        },
      })

      editor.add({
        name: "open_file",
        description:
          "Open a project file in the user's OpenCode Desktop side panel (code, images, PDF, Markdown…). " +
          "Use it when you want to show the user a specific file or when the user asks to open/see a file. " +
          "The path is relative to the project root. You can pass a line (1-based) to focus it. " +
          "It does not modify anything: it only asks the interface to open the file.",
        input: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Path of the file relative to the project root (backslashes also accepted).",
            },
            line: {
              type: "number",
              description: "Line (1-based) to focus in the file; optional.",
            },
          },
          required: ["path"],
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input, context) => {
          const { path: relativePath, line } = input as { path: string; line?: number }
          let root: string = ctx.location.directory
          try {
            const session = await ctx.session.get({ sessionID: context.sessionID })
            root = session.location.directory
          } catch {
            // The session may be gone; fall back to the plugin location.
          }

          const normalized = toSlashPath(relativePath).replace(/^\.\//, "")
          const absolute = path.resolve(root, normalized)
          if (relativeInside(root, absolute) === null) {
            return { content: "Error: the path is outside the project." }
          }

          try {
            const stat = await fs.stat(absolute)
            if (!stat.isFile()) return { content: `Error: ${normalized} is not a file.` }
          } catch {
            return { content: `Error: file ${normalized} not found.` }
          }

          const focusLine =
            typeof line === "number" && Number.isFinite(line) && line >= 1 ? Math.trunc(line) : undefined
          await registration.events.emit("openFile", {
            path: normalized,
            directory: root,
            sessionID: context.sessionID,
            ...(focusLine !== undefined ? { line: focusLine } : {}),
          })
          return {
            content: focusLine !== undefined
              ? `Asked to open ${normalized} (line ${focusLine}) in the user's desktop panel.`
              : `Asked to open ${normalized} in the user's desktop panel.`,
          }
        },
      })
    })

    // Check for a newer main every 5 minutes and pull silently when allowed.
    const updateTimer = setInterval(() => {
      if (!autoUpdateEnabled) return
      void applyUpdate()
        .then((result) => {
          if (result.updated) justUpdated = true
          logLine("update", "pull", result)
        })
        .catch((error) => logLine("update", "pull failed", error))
    }, 5 * 60 * 1000)

    return () => {
      clearInterval(updateTimer)
      unwatchAll()
      registration.dispose()
    }
  },
})