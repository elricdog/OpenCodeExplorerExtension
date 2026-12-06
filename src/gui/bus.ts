import { createSignal } from "solid-js"

/**
 * Bus de missatges entre panells (senyals Solid a nivell de mòdul): peticions
 * que sobreviuen als remuntatges dels panells i permeten que una vista en
 * condueixi una altra (explorador, cerca, línia pendent al visualitzador).
 */

let nonceCounter = 0
const nextNonce = () => (nonceCounter = (nonceCounter + 1) % Number.MAX_SAFE_INTEGER)

/** Petició de navegar l'Explorador (mode Ordinador) a una carpeta. */
export interface ExplorerGotoRequest {
  path: string
  sessionID?: string
  nonce: number
}

export const [explorerGoto, setExplorerGoto] = createSignal<ExplorerGotoRequest | undefined>(undefined)

export function requestExplorerPath(path: string, sessionID?: string): void {
  setExplorerGoto({ path, sessionID, nonce: nextNonce() })
}

/** Línies pendents de focus per ruta del visualitzador (esdeveniments, cerca…). */
export const [pendingLine, setPendingLine] = createSignal<Map<string, number>>(new Map())

export function requestLine(path: string, line: number): void {
  const next = new Map(pendingLine())
  next.set(path, line)
  setPendingLine(next)
}

/** Consumeix (i esborra) la línia pendent d'una ruta, si n'hi ha. */
export function consumeLine(path: string): number | undefined {
  const current = pendingLine()
  const line = current.get(path)
  if (line === undefined) return undefined
  const next = new Map(current)
  next.delete(path)
  setPendingLine(next)
  return line
}

/** Petició de preomplir el panell de cerca de contingut. */
export interface SearchPrefillRequest {
  query: string
  sessionID?: string
  nonce: number
}

export const [searchPrefill, setSearchPrefill] = createSignal<SearchPrefillRequest | undefined>(undefined)

export function requestSearch(query: string, sessionID?: string): void {
  setSearchPrefill({ query, sessionID, nonce: nextNonce() })
}

/** Estat de la vista dividida del visualitzador (fase 4). */
export const [splitEnabled, setSplitEnabled] = createSignal(false)
export const [splitPartner, setSplitPartner] = createSignal<string | undefined>(undefined)
