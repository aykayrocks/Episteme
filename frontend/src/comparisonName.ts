import type { Comparison } from './api.ts'
import * as dates from './dates.ts'

/**
 * What we call a comparison in a list: the name that the user saved it
 * under, or else its first paper and how many others there are.
 */
export function nameOf({ result, saved_name }: Comparison): string {
  if (saved_name) return saved_name
  const others = result.papers.length - 1
  return `${result.papers[0].title} and ${others} other ${others === 1 ? 'paper' : 'papers'}`
}

export const dayOf = ({ made_at }: Comparison) => dates.dayOf(made_at)
