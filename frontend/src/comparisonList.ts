import type { Paper } from './api.ts'
import { nameField } from './fields.ts'

// The backend has the same limit in compare_list.py.
export const MOST_PAPERS = 15

/** False if there is only the abstract to read. */
export const hasFullText = (paper: Paper) =>
  paper.full_text !== 'refused' && paper.full_text !== 'none'

export const isReadable = (paper: Paper) =>
  paper.has_profile || hasFullText(paper) || paper.abstract !== null

/** Ask first if taking papers off the comparison list deletes a PDF. */
export function canTakeOff(papers: Paper[]): boolean {
  if (!papers.some((paper) => paper.full_text === 'yours' && !paper.is_saved)) return true
  return window.confirm(
    'Take it off the list? The PDF is not in My papers, so Episteme will also delete its copy, ' +
      'unless an earlier comparison uses it. Your own file is not touched.',
  )
}

const SOURCES = {
  yours: 'Your PDF',
  found: 'Full paper',
  online: 'Free online: Episteme will get the full paper',
  refused: 'Abstract only: Episteme could not download the free PDF',
  none: 'Abstract only: no free PDF is known',
}

export function describe(paper: Paper): string {
  const field = paper.field_ids?.[0]
  const facts = [paper.year, field === undefined ? 'Field unknown' : nameField(field)]
  if (!isReadable(paper)) facts.push('Cannot be read: no abstract, and you have not added its PDF')
  else {
    if (paper.has_profile) facts.push('Has a profile')
    facts.push(SOURCES[paper.full_text])
  }
  if (paper.is_retracted) facts.push('Retracted: do not rely on it')
  return facts.filter(Boolean).join(' · ')
}
