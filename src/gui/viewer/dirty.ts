import { createSignal } from "solid-js"

/** Paths with unsaved editor changes; drives the dirty dot on viewer tabs. */
export const [dirtyPaths, setDirtyPaths] = createSignal<ReadonlySet<string>>(new Set())

/**
 * Marks a path dirty or clean. Uses the updater form so callers inside
 * computations never read the signal they write (that would loop forever).
 */
export function markDirty(path: string, dirty: boolean): void {
  setDirtyPaths((prev) => {
    const has = prev.has(path)
    if (dirty === has) return prev
    const next = new Set(prev)
    if (dirty) next.add(path)
    else next.delete(path)
    return next
  })
}
