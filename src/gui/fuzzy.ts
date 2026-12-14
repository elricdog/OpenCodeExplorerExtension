/**
 * Subsequence fuzzy match: all query characters appear in order. Returns the
 * score (higher = tighter match, gaps subtract) or `undefined` when the query
 * is not a subsequence of the name.
 */
export function fuzzyScore(name: string, query: string): number | undefined {
  if (!query) return 0
  const lower = name.toLowerCase()
  let score = 0
  let cursor = 0
  for (const char of query.toLowerCase()) {
    const index = lower.indexOf(char, cursor)
    if (index < 0) return undefined
    score -= index - cursor
    cursor = index + 1
  }
  return score
}