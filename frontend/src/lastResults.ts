import type { Paper } from './api.ts'
import { hasFullText } from './comparisonList.ts'

const MOST = 3

// The papers of the last search, the best match first.
let results: Paper[] = []

export function rememberResults(papers: Paper[]) {
  results = papers
}

/** Papers from the same search as this one that can be read in full. They cost no new search. */
export function freeFromSearch(paper: Paper): Paper[] {
  if (!results.some((one) => one.id === paper.id)) return []
  return results
    .filter((one) => one.id !== paper.id && hasFullText(one) && !one.is_retracted)
    .slice(0, MOST)
}
