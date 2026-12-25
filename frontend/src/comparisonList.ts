import type { Paper } from './api.ts'
import { nameField } from './fields.ts'

// The backend has the same limit in compare_list.py.
export const MOST_PAPERS = 15

export const isReadable = (paper: Paper) =>
  paper.has_profile || paper.file_name !== null || paper.abstract !== null

/** Ask first if taking papers off the comparison list deletes a PDF. */
export function canTakeOff(papers: Paper[]): boolean {
  if (!papers.some((paper) => paper.file_name && !paper.is_saved)) return true
  return window.confirm(
    'Take it off the list? The PDF is not in My papers, so Episteme will also delete its copy, ' +
      'unless an earlier comparison uses it. Your own file is not touched.',
  )
}

export function describe(paper: Paper): string {
  const field = paper.field_ids?.[0]
  const facts = [paper.year, field === undefined ? 'Field unknown' : nameField(field)]
  if (!isReadable(paper)) facts.push('Cannot be read: no abstract, and you have not added its PDF')
  else if (paper.has_profile) facts.push('Has a profile')
  else facts.push(paper.file_name ? 'Your PDF' : 'Abstract only')
  if (paper.is_retracted) facts.push('Retracted: do not rely on it')
  return facts.filter(Boolean).join(' · ')
}
