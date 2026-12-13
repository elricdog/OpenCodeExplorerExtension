/** One reversible file operation, newest last. */
export interface UndoOp {
  kind: "copy" | "move"
  /** Absolute source paths the operation touched. */
  sources: string[]
  /** Destination directory of the operation. */
  destDir: string
}

const UNDO_LIMIT = 20

const log: UndoOp[] = []

/** Records an operation so «Undo» can reverse it. */
export function recordUndo(op: UndoOp): void {
  log.push(op)
  if (log.length > UNDO_LIMIT) log.shift()
}

/** Pops the newest operation; undefined when the log is empty. */
export function popUndo(): UndoOp | undefined {
  return log.pop()
}

/** Number of reversible operations waiting. */
export function undoCount(): number {
  return log.length
}

/** Test helper: empties the log. */
export function clearUndo(): void {
  log.length = 0
}