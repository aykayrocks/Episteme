import type { Paper } from './api.ts'
import { hasFullText } from './comparisonList.ts'

/** Says how much of a paper there is to read, before anybody opens it. */
export function ReadLabel({ paper }: { paper: Paper }) {
  // The user knows that they added a PDF.
  if (paper.full_text === 'yours') return null
  const [kind, text] = hasFullText(paper)
    ? ['full', 'Full paper, free']
    : paper.full_text === 'refused' || paper.free_url
      ? ['elsewhere', 'Free on another website']
      : ['locked', paper.abstract ? 'Abstract only' : 'Title only, no abstract']
  return <p className={`read-label ${kind}`}>{text}</p>
}
