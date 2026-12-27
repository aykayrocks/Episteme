import type { Quote } from './api.ts'

// The backend uses these names when a paper's own headings do not tell us more.
const UNKNOWN_SECTIONS = ['front', 'other']

/** Where a quote stands. `place` can be a link to the page, and `section` comes behind it. */
export function placeOf({ page, section }: Pick<Quote, 'page' | 'section'>): {
  place: string
  section: string
} {
  if (page === null && section === 'abstract') return { place: 'From the abstract', section: '' }
  return {
    place: page === null ? 'From the full text' : `Page ${page} of the PDF`,
    section: UNKNOWN_SECTIONS.includes(section) ? '' : `, ${section}`,
  }
}
