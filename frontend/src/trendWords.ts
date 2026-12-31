import type { TrendIdea, TrendReport, TrendRow } from './api.ts'
import { nameField } from './fields.ts'

// What a report says in words and numbers. The page and the downloaded file both use it, so the two
// always say the same.

type Result = TrendReport['result']
type Period = Result['periods'][number]

export const number = (value: number) => value.toLocaleString('en')

export const showShare = (share: number) =>
  share >= 10 ? number(Math.round(share)) : share.toFixed(1)

export const showYears = ({ year_from, year_to }: Period) =>
  `${year_from}–${String(year_to).slice(-2)}`

/** How many papers there are, and how many of them Episteme read. */
export function sayTotal({ field, result }: TrendReport): string {
  const { total, years, papers } = result
  return (
    `OpenAlex has ${number(total)} papers from ${years[0].year} to ${years[years.length - 1].year} ` +
    `with these words in the title or abstract${field ? `, in ${nameField(field)}` : ''}. ` +
    `Episteme read the abstracts of ${number(papers.length)} of them, the best matches from each period.`
  )
}

/** Research as a whole grows every year, so more papers alone do not make a topic more popular. */
export function sayGrowth(years: Result['years']): string {
  const [first] = years
  // The last year is not over, so we use the one before it.
  const last = years[years.length - 2]
  const change = first.share > 0 ? last.share / first.share : null
  const verdict =
    change === null
      ? ''
      : change > 1.2
        ? ' So it grew faster than research as a whole.'
        : change < 0.8
          ? ' So it grew more slowly than research as a whole.'
          : ' So it kept pace with research as a whole.'
  return (
    `In ${first.year}, ${showShare(first.share)} of every 100,000 papers in OpenAlex were about this. ` +
    `In ${last.year}, it was ${showShare(last.share)}.${verdict}`
  )
}

const percent = (part: number, whole: number) => (whole ? Math.round((100 * part) / whole) : 0)

/** The share of the papers in each period. `strength` goes from 0 to 1, for the highest share. */
export function showShares(rows: TrendRow[], periods: Period[]) {
  const shares = rows.map((row) => row.periods.map((count, i) => percent(count, periods[i].papers)))
  const most = Math.max(1, ...shares.flat())
  return shares.map((row, place) =>
    row.map((share, i) => ({
      text: `${share === 0 && rows[place].periods[i] > 0 ? '<1' : share}%`,
      strength: share / most,
    })),
  )
}

export const sayChange = ({ change }: TrendRow) =>
  change === 'up' ? '▲ more' : change === 'down' ? '▼ less' : ''

/** Older reports have method pairs that Episteme would not suggest any more. */
export const listIdeas = ({ ideas, ideas_dropped }: Result) =>
  ideas.filter(({ kind }) => ideas_dropped !== null || kind !== 'combination')

/** What happened when Episteme looked for each idea in all of OpenAlex. */
export function sayChecked(result: Result): string[] {
  const { ideas, ideas_dropped: dropped, ideas_unchecked: unchecked } = result
  if (dropped === null) {
    return ['This report is from before Episteme checked its ideas in all of OpenAlex.']
  }
  const said: string[] = []
  const all = ideas.length + dropped
  if (all > 0) {
    said.push(
      `Episteme looked for ${all === 1 ? 'one idea' : `${all} ideas`} in all ${number(result.total)} papers on this topic. ` +
        (dropped === 0 ? 'All of them held up.' : `It left out ${dropped} that did not hold up.`),
    )
  }
  if (unchecked > 0) {
    said.push(
      `${unchecked === 1 ? 'One more idea' : `${unchecked} more ideas`} could not be checked, so ` +
        `${unchecked === 1 ? 'it is' : 'they are'} not shown. Explore the topic again tomorrow.`,
    )
  }
  if (ideas.length === 0) {
    said.push(
      'Nothing is left to suggest. Try a broader topic, or look at what authors say is still unknown.',
    )
  }
  return said
}

/** How many papers are behind an idea. The report has only some of them. */
export const countBehind = ({ kind, counts }: TrendIdea) =>
  kind === 'combination' ? counts[1] : counts[0]

/** An idea in words. It is about the papers analysed, and never says that nobody studied it. */
export function describeIdea(idea: TrendIdea, result: Result): { title: string; reason: string } {
  const { title, reason } = nameIdea(idea, result)
  return { title: title[0].toUpperCase() + title.slice(1), reason }
}

function nameIdea(idea: TrendIdea, result: Result) {
  const { kind, names, counts, similar, in_openalex: found, expected, earlier } = idea
  const [one, two] = names
  const recent = result.periods[3].year_from
  // Only reports from before the check have no number here.
  const inAll = (what: string) =>
    found === null
      ? ''
      : ` In all of OpenAlex, ${number(found)} of the ${number(result.total)} papers on this topic ${what}`
  if (kind === 'asked') {
    return {
      title: `Open questions about ${one}`,
      reason: `Among the papers analysed, ${counts[0]} since ${recent} say that something about it is unknown or needs more research.${inAll('mention it.')}`,
    }
  }
  if (kind === 'combination') {
    return {
      title: `${one} together with ${two}`,
      reason: `Papers on this topic rarely mention both.${inAll(`do. If the two had nothing to do with each other, it would be about ${number(expected ?? 0)}.`)} It may still be worth a look: among the papers analysed, ${counts[1]} mention ${two} with methods that often appear beside ${one}, such as ${similar.join(', ')}.`,
    }
  }
  if (kind === 'new_method') {
    const before = earlier === 0 ? 'none' : `only ${number(earlier ?? 0)}`
    return {
      title: `Rare and recent here: ${one}`,
      reason: `Only ${counts[0]} of the ${result.papers.length} papers analysed mention it, all since ${recent}.${inAll(`mention it, ${before} of them from before ${recent}.`)}`,
    }
  }
  return {
    title: `Studies in ${one}`,
    reason: `Of the ${counts[1]} papers analysed that name a country, ${counts[0] === 0 ? 'none names' : counts[0] === 1 ? 'only 1 names' : `only ${counts[0]} name`} one in ${one}.${inAll('name one.')}`,
  }
}
