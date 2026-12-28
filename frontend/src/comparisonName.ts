import type { Comparison } from './api.ts'

/** What we call a comparison in a list: its first paper, and how many others there are. */
export function nameOf({ result }: Comparison): string {
  const others = result.papers.length - 1
  return `${result.papers[0].title} and ${others} other ${others === 1 ? 'paper' : 'papers'}`
}

export const dayOf = ({ made_at }: Comparison) =>
  new Date(made_at).toLocaleDateString('en', { dateStyle: 'medium' })
