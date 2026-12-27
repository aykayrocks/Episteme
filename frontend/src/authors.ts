import type { Paper } from './api.ts'

const SHOWN_AUTHORS = 3

export function listAuthors(authors: string[]): string {
  if (authors.length <= SHOWN_AUTHORS) return authors.join(', ')
  return `${authors.slice(0, SHOWN_AUTHORS).join(', ')} and ${authors.length - SHOWN_AUTHORS} more`
}

const LONGEST_TITLE = 40

/** Short names such as "Chae and others, 2021", by paper ID. Each paper gets another name. */
export function nameShortly(papers: Pick<Paper, 'id' | 'title' | 'authors' | 'year'>[]) {
  const names = papers.map(({ id, title, authors, year }) => {
    const family = authors.map((name) => name.trim().split(/\s+/).at(-1) ?? name)
    const short = title.length > LONGEST_TITLE ? `${title.slice(0, LONGEST_TITLE).trim()}…` : title
    const who =
      family.length === 0
        ? `“${short}”`
        : family.length === 1
          ? family[0]
          : family.length === 2
            ? family.join(' and ')
            : `${family[0]} and others`
    return { id, name: `${who}, ${year ?? 'no year'}` }
  })
  return new Map(
    names.map(({ id, name }, place) => {
      const isShared = names.filter((one) => one.name === name).length > 1
      const before = names.slice(0, place).filter((one) => one.name === name).length
      // The same mark as in a reference list: 2021a, 2021b.
      const mark = year(name) ? String.fromCharCode(97 + before) : ` (${before + 1})`
      return [id, isShared ? name + mark : name]
    }),
  )
}

const year = (name: string) => /\d$/.test(name)
