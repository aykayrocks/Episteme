import type { Collection, Paper } from './api.ts'
import type { View } from './libraryChoices.ts'

/** By reading progress. The sidebar shows them under "All papers". */
export const READING_LISTS: { view: 'to_read' | 'reading' | 'finished'; name: string }[] = [
  { view: 'to_read', name: 'To read' },
  { view: 'reading', name: 'Reading now' },
  { view: 'finished', name: 'Finished' },
]

/** The other lists that everyone has. "Saved gaps" is not here, because it holds no papers. */
export const LISTS: { view: View; name: string }[] = [
  { view: 'pdfs', name: 'Your PDFs' },
  { view: 'methods', name: 'Saved methodologies' },
]

export function belongs(paper: Paper, view: View): boolean {
  if (view === 'all') return true
  if (view === 'to_read' || view === 'reading' || view === 'finished') {
    return paper.reading_status === view
  }
  if (view === 'pdfs') return paper.full_text === 'yours'
  if (view === 'methods') return paper.saved_method !== null
  if (view === 'gaps') return false
  return paper.collection_ids.includes(view)
}

/** The chosen list, or all papers if it was one of the user's own lists that is gone. */
export function findView(view: View, collections: Collection[]): View {
  const isGone = typeof view === 'number' && !collections.some((one) => one.id === view)
  return isGone ? 'all' : view
}

/** What a list is called. All papers together need no name. */
export function nameView(view: View, collections: Collection[]): string | undefined {
  if (view === 'gaps') return 'Saved gaps'
  if (typeof view === 'number') return collections.find((one) => one.id === view)?.name
  return [...READING_LISTS, ...LISTS].find((one) => one.view === view)?.name
}
