import { Explorer } from "../rpc.js"
import type { definition } from "./definition.js"
import type { SetupContext } from "@opencode/plugin/gui"

type Ctx = SetupContext<typeof definition>

/** Fire-and-forget GUI log line, written by the server to its log file. */
export function guiLog(ctx: Ctx, scope: string, message: string, data?: unknown): void {
  try {
    void ctx.client
      .rpc(Explorer)
      .log({ scope, message, data: data === undefined ? undefined : JSON.stringify(data) })
      .catch(() => undefined)
  } catch {
    // Never break the GUI over logging.
  }
}