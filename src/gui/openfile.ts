import type { SessionRef, SetupContext } from "@opencode/plugin/gui"
import type { definition } from "./definition.js"

type Ctx = SetupContext<typeof definition>

/**
 * Opens a file in OpenCode's native viewer (the app's own file links).
 * Returns false when no link handler matched.
 */
export function openInNativeViewer(ctx: Ctx, session: SessionRef, path: string): boolean {
  return ctx.links.open({ href: path, exact: true, background: true, session })
}