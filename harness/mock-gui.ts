/**
 * Test double for `@opencode/plugin/gui` used by the visual harness.
 * The harness swaps the context per run through `setMockCtx`.
 */
let current: unknown

export function setMockCtx(ctx: unknown): void {
  current = ctx
}

export function usePlugin(): unknown {
  return current
}

// Registries and helpers the components import but never call in the harness.
export const Plugin = { define: (def: unknown) => def }
export const Command = { __name: "Command" }
export const MenuItem = { __name: "MenuItem" }
export const Panel = { __name: "Panel" }
export const SettingsPage = { __name: "SettingsPage" }
export const Style = { __name: "Style" }
export const Store = { global: (_schema: unknown, initial: unknown) => initial }