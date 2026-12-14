import { watch, type FSWatcher } from "node:fs"

const DEBOUNCE_MS = 250
const MAX_WATCHERS = 16

interface WatchEntry {
  watcher: FSWatcher
  timer?: ReturnType<typeof setTimeout>
}

const watchers = new Map<string, WatchEntry>()

/** Emits `fsChanged` for a directory, debounced so bursts coalesce. */
function notify(directory: string, emit: (directory: string) => void): void {
  const entry = watchers.get(directory)
  if (!entry) return
  clearTimeout(entry.timer)
  entry.timer = setTimeout(() => emit(directory), DEBOUNCE_MS)
}

/** Watches a directory (replacing any previous watcher on it); evicts the oldest beyond the cap. */
export function watchDirectory(directory: string, emit: (directory: string) => void): void {
  if (!directory) return
  unwatchDirectory(directory)
  let watcher: FSWatcher
  try {
    watcher = watch(directory, () => notify(directory, emit))
  } catch {
    return
  }
  watchers.set(directory, { watcher })
  while (watchers.size > MAX_WATCHERS) {
    const oldest = watchers.keys().next().value
    if (oldest === undefined) break
    unwatchDirectory(oldest)
  }
}

/** Stops watching one directory. */
export function unwatchDirectory(directory: string): void {
  const entry = watchers.get(directory)
  if (!entry) return
  clearTimeout(entry.timer)
  entry.watcher.close()
  watchers.delete(directory)
}

/** Stops every watcher (plugin teardown). */
export function unwatchAll(): void {
  for (const directory of [...watchers.keys()]) unwatchDirectory(directory)
}
