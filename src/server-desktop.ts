import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import type { FsOpItemResult, FsOpResult } from "./rpc.js"

const execFileAsync = promisify(execFile)

/** Free and total bytes of the filesystem holding `file`. */
export async function diskFreeImpl(file: string): Promise<{ free: number; total: number; error?: string }> {
  try {
    if (process.platform === "win32") {
      const drive = path.parse(file).root.replace(/\\$/, "") // "C:"
      const { stdout } = await execFileAsync(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          `Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='${drive}'" | ForEach-Object { "$($_.FreeSpace),$($_.Size)" }`,
        ],
        { timeout: 15_000, windowsHide: true },
      )
      const [free, total] = stdout.trim().split(",").map(Number)
      if (!Number.isFinite(free) || !Number.isFinite(total)) return { free: 0, total: 0, error: "unavailable" }
      return { free, total }
    }
    const stat = await fs.statfs(file || path.parse(file).root)
    const blockSize = Number(stat.bsize)
    return { free: Number(stat.bavail) * blockSize, total: Number(stat.blocks) * blockSize }
  } catch (error) {
    return { free: 0, total: 0, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Sends paths to the Windows recycle bin (or the XDG trash elsewhere). */
export async function recycleEntries(paths: string[]): Promise<FsOpResult> {
  const results: FsOpItemResult[] = []
  for (const file of paths) {
    try {
      if (process.platform === "win32") {
        const escaped = file.split("'").join("''")
        const script =
          `Add-Type -AssemblyName Microsoft.VisualBasic; $p = '${escaped}'; ` +
          `if (Test-Path -LiteralPath $p) { $i = Get-Item -LiteralPath $p; ` +
          `if ($i.PSIsContainer) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } ` +
          `else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } }`
        await execFileAsync("powershell.exe", ["-NoProfile", "-Command", script], {
          timeout: 20_000,
          windowsHide: true,
        })
      } else {
        const trash = path.join(os.homedir(), ".local", "share", "Trash", "files")
        await fs.mkdir(trash, { recursive: true })
        await fs.rename(file, path.join(trash, `${path.basename(file)}.${Date.now()}`))
      }
      results.push({ path: file, ok: true })
    } catch (error) {
      results.push({ path: file, ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }
  return { results }
}

export async function shellOpenImpl(file: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (process.platform === "win32") await execFileAsync("cmd", ["/c", "start", "", `"${file}"`], { windowsHide: true })
    else if (process.platform === "darwin") await execFileAsync("open", [file], { windowsHide: true })
    else await execFileAsync("xdg-open", [file], { windowsHide: true })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function showInExplorerImpl(file: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (process.platform === "win32") {
      // Explorer exits non-zero even on success; ignore the exit code.
      await execFileAsync("explorer.exe", [`/select,${file}`], { windowsHide: true }).catch(() => undefined)
    } else if (process.platform === "darwin") {
      await execFileAsync("open", ["-R", file], { windowsHide: true })
    } else {
      await execFileAsync("xdg-open", [path.dirname(file)], { windowsHide: true })
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function openInEditorImpl(file: string, editor: string | undefined): Promise<{ ok: boolean; error?: string }> {
  const command = (editor?.trim() || "code").split(/\s+/)
  try {
    const { spawn } = await import("node:child_process")
    const child = spawn(command[0], [file, ...command.slice(1)], { detached: true, stdio: "ignore", windowsHide: true })
    child.unref()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}