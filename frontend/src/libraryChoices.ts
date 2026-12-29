import { useSyncExternalStore } from 'react'
import type { Paper } from './api.ts'

// A number is the ID of one of the user's own lists.
export type View =
  | 'all'
  | 'to_read'
  | 'reading'
  | 'finished'
  | 'pdfs'
  | 'methods'
  | 'comparisons'
  | 'gaps'
  | number

// The last three put the papers with that reading progress first.
export type Order = 'saved' | 'newest' | 'cited' | 'title' | 'to_read' | 'reading' | 'finished'

/** What the user chose to see in My papers. */
export type Choices = {
  view: View
  tag: string
  order: Order
  words: string
  /** How many papers to draw. */
  most: number
}

// A library of 1,000 papers takes seconds to draw on a slow laptop, and again after every change.
export const AT_ONCE = 50

export const FIRST_CHOICES: Choices = {
  view: 'all',
  tag: '',
  order: 'saved',
  words: '',
  most: AT_ONCE,
}

/** Kept while the user looks at another page, so that Back finds the list as it was. */
let choices = FIRST_CHOICES
const followers = new Set<() => void>()

/** Another choice gives another list, which starts short again. */
export function choose(change: Partial<Choices>) {
  choices = { ...choices, most: AT_ONCE, ...change }
  for (const follow of followers) follow()
}

function follow(onChange: () => void) {
  followers.add(onChange)
  return () => followers.delete(onChange)
}

/** The sidebar and the page both read the choices from here, so they always agree. */
export const useChoices = () => useSyncExternalStore(follow, () => choices)

/** Every word must be somewhere in the paper's title, authors, tags or notes, in any order. */
export function findPapers(papers: Paper[], words: string): Paper[] {
  const wanted = simplify(words).split(/\s+/).filter(Boolean)
  if (wanted.length === 0) return papers
  return papers.filter(({ title, authors, tags, notes }) => {
    const text = simplify([title, ...authors, ...tags, ...notes.map((note) => note.text)].join('\n'))
    return wanted.every((word) => text.includes(word))
  })
}

/** Ignore capitals and accents, so that "rohner" finds "Röhner". */
function simplify(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}
