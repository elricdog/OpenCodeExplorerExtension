/**
 * Test double for `@opencode/plugin/gui`: the components under test only read
 * the context through `usePlugin`, so the mock swaps the context per test.
 */
let current: unknown

export function setMockCtx(ctx: unknown): void {
  current = ctx
}

export function usePlugin(): unknown {
  return current
}

// Registries and helpers the components import but never call in tests.
export const Plugin = { define: (def: unknown) => def }
export const Command = { __name: "Command" }
export const MenuItem = { __name: "MenuItem" }
export const Panel = { __name: "Panel" }
export const SettingsPage = { __name: "SettingsPage" }
export const Style = { __name: "Style" }
export const Store = { global: (_schema: unknown, initial: unknown) => initial }