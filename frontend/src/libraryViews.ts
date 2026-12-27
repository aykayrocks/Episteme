import type { Collection, Paper } from './api.ts'
import type { View } from './libraryChoices.ts'

/** The lists that everyone has. "Saved gaps" is not here, because it holds no papers. */
export const LISTS: { view: View; name: string }[] = [
  { view: 'all', name: 'All papers' },
  { view: 'reading', name: 'Reading list' },
  { view: 'finished', name: 'Finished' },
  { view: 'pdfs', name: 'Your PDFs' },
  { view: 'methods', name: 'Saved methodologies' },
]

export function belongs(paper: Paper, view: View): boolean {
  if (view === 'all') return true
  if (view === 'reading') return ['to_read', 'reading'].includes(paper.reading_status ?? '')
  if (view === 'finished') return paper.reading_status === 'finished'
  if (view === 'pdfs') return paper.full_text === 'yours'
  if (view === 'methods') return paper.saved_method !== null
  if (view === 'gaps') return false
  return paper.collection_ids.includes(view)
}

/** The chosen list, or all papers if it was a collection that is gone. */
export function findView(view: View, collections: Collection[]): View {
  const isGone = typeof view === 'number' && !collections.some((one) => one.id === view)
  return isGone ? 'all' : view
}
