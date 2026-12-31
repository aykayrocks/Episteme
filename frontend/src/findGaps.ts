import type { Comparison, Gap, Quote, SharedItem } from './api.ts'
import { CONTINENTS, countryOf } from './countries.ts'
import type { Topic } from './topics.ts'
import { hasWord } from './words.ts'

export type Compared = Comparison['result']

/**
 * What the papers say about two things together, such as a method and a region.
 *
 * "papers": some papers have both. "open": no paper has both, although one of the two is in several
 * papers. "unclear": a paper has one of them, and nothing was found in it about the other topic, so it
 * may have both. "nothing": each is in one paper only, so it means little that they never meet.
 */
export type Meeting = { state: 'papers' | 'open' | 'unclear' | 'nothing'; paperIds: number[] }

const papersOf = (items: SharedItem[]) =>
  new Set(items.flatMap((item) => item.mentions.map((mention) => mention.paper_id)))

export function meet(
  result: Compared,
  [topic, one]: [Topic, SharedItem],
  [otherTopic, other]: [Topic, SharedItem],
): Meeting {
  const [withOne, withOther] = [papersOf([one]), papersOf([other])]
  const paperIds = [...withOne].filter((id) => withOther.has(id))
  if (paperIds.length > 0) return { state: 'papers', paperIds }
  const [known, otherKnown] = [papersOf(result.topics[topic]), papersOf(result.topics[otherTopic])]
  const isUnclear =
    [...withOne].some((id) => !otherKnown.has(id)) || [...withOther].some((id) => !known.has(id))
  if (isUnclear) return { state: 'unclear', paperIds }
  return { state: withOne.size > 1 || withOther.size > 1 ? 'open' : 'nothing', paperIds }
}

/** The short name in brackets that one of the papers gives, such as "LSTM". */
export function shortName({ name, mentions }: SharedItem): string | undefined {
  if (name.includes('(')) return undefined
  return mentions
    .map(({ words }) => words.match(/\(([A-Z][\w-]{1,9})\)/)?.[1])
    .find((short) => short && short[0] === name[0].toUpperCase() && short !== name)
}

/** The quotes of some papers about some things, one entry for each paper. */
export function collectProof(result: Compared, items: SharedItem[], paperIds?: number[]) {
  const proof: Gap['proof'] = []
  for (const { id, title } of result.papers) {
    if (paperIds && !paperIds.includes(id)) continue
    const exact = new Map<string, Quote>()
    const others = new Map<string, Quote>()
    const mentions = items.flatMap((item) =>
      item.mentions.map((mention) => ({ ...mention, names: [item.name, shortName(item) ?? ''] })),
    )
    for (const { paper_id, words, names, quotes } of mentions) {
      if (paper_id !== id) continue
      // The quotes prove a whole answer, so some of them can be about something else.
      const naming = quotes.filter(({ text }) => [words, ...names].some((name) => hasWord(text, name)))
      for (const quote of naming) exact.set(quote.text, quote)
      if (naming.length === 0) for (const quote of quotes) others.set(quote.text, quote)
    }
    // The quotes that name the thing come first.
    const quotes = new Map([...exact, ...others])
    if (quotes.size > 0) proof.push({ paper_id: id, title, quotes: [...quotes.values()] })
  }
  return proof
}

/** What no paper did when two things never meet, and what to ask about it. */
type Pair = {
  topics: [Topic, Topic]
  did: (one: string, other: string) => string
  question: (one: string, other: string) => string
}

const PAIRS: Pair[] = [
  {
    topics: ['techniques', 'datasets'],
    did: (one, other) => `used ${one} with ${other}`,
    question: (one, other) => `What would ${one} show when it is used with ${other}?`,
  },
  {
    topics: ['techniques', 'regions'],
    did: (one, other) => `used ${one} with data from ${other}`,
    question: (one, other) => `Would ${one} give similar results with data from ${other}?`,
  },
  {
    topics: ['datasets', 'regions'],
    did: (one, other) => `studied ${one} in ${other}`,
    question: (one, other) => `Would a study of ${one} find the same in ${other}?`,
  },
  {
    topics: ['techniques', 'metrics'],
    did: (one, other) => `tested ${one} with ${other}`,
    question: (one, other) => `How good is ${one} when it is judged by ${other}?`,
  },
]

const HAS: Record<Topic, string> = {
  techniques: 'use',
  datasets: 'study',
  metrics: 'measure',
  regions: 'have data from',
  assumptions: 'assume',
}

// More would only be a longer list of combinations that nobody chose.
const MOST_GAPS = 5
// Without this, one popular method would be in every gap.
const MOST_FOR_ONE = 2

/** A gap, and the words that look for it in all of OpenAlex, if there are good ones. */
export type FoundGap = Gap & { words: string | null }

/** The start of a sentence about what no paper did. */
export const noneOf = (papers: number) =>
  papers === 2 ? 'Neither of the 2 papers' : `None of the ${papers} papers`

const EITHER = new Intl.ListFormat('en', { type: 'disjunction' })

/** What no paper did: first about places, which are easy to understand, then about other things. */
export const findGaps = (comparison: Comparison): FoundGap[] => [
  ...findPlaceGaps(comparison),
  ...findPairGaps(comparison),
]

/** Countries and continents that are missing. We say so only if we know the country of every paper. */
function findPlaceGaps({ id, result }: Comparison): FoundGap[] {
  const { regions, datasets } = result.topics
  const places = regions.map((region) => ({ region, place: countryOf(region.name) }))
  const isClear =
    papersOf(regions).size === result.papers.length && places.every(({ place }) => place)
  if (!isClear) return []

  const countriesOf = (paperId: number) =>
    new Set(
      places
        .filter(({ region }) => region.mentions.some((mention) => mention.paper_id === paperId))
        .map(({ place }) => place?.country),
    )
  const nobody = noneOf(result.papers.length)
  const shared = { comparison_id: id, kind: 'papers' as const, proof: collectProof(result, regions) }
  const gaps: FoundGap[] = []
  if (result.papers.every((paper) => countriesOf(paper.id).size === 1)) {
    gaps.push({
      ...shared,
      title: `${nobody} used data from more than one country.`,
      why: `Among the ${result.papers.length} papers analysed, Episteme found one country in each.`,
      question: 'Would the results be the same in another country?',
      words: null,
    })
  }
  const missing = CONTINENTS.filter((name) => places.every(({ place }) => place?.continent !== name))
  if (missing.length > 0) {
    // One thing that several papers studied says best what the search is about.
    const [subject] = datasets
      .filter((one) => papersOf([one]).size > 1)
      .toSorted((a, b) => papersOf([b]).size - papersOf([a]).size)
    gaps.push({
      ...shared,
      title: `${nobody} has data from ${EITHER.format(missing)}.`,
      why: `Among the ${result.papers.length} papers analysed, the data comes from ${regions.map((one) => one.name).join(', ')}.`,
      question: 'Would the results be the same there?',
      words: subject ? `${subject.name} ${missing[0]}` : null,
    })
  }
  return gaps
}

/** Things that several papers have, but never together. The most common things come first. */
function findPairGaps({ id, result }: Comparison): FoundGap[] {
  const found = PAIRS.flatMap((pair) => {
    const [topic, otherTopic] = pair.topics
    return result.topics[topic].flatMap((one) =>
      result.topics[otherTopic]
        .filter((other) => meet(result, [topic, one], [otherTopic, other]).state === 'open')
        .map((other) => ({ pair, one, other })),
    )
  })
  const size = ({ one, other }: (typeof found)[number]) =>
    one.mentions.length + other.mentions.length
  const used = new Map<string, number>()
  const chosen = found
    .toSorted((a, b) => size(b) - size(a))
    .filter(({ one, other }) => {
      const names = [one.name, other.name]
      if (names.some((name) => (used.get(name) ?? 0) >= MOST_FOR_ONE)) return false
      for (const name of names) used.set(name, (used.get(name) ?? 0) + 1)
      return true
    })
    .slice(0, MOST_GAPS)
  return chosen.map(({ pair, one, other }) => ({
    title: `${noneOf(result.papers.length)} ${pair.did(one.name, other.name)}.`,
    why:
      `Among the ${result.papers.length} papers analysed, ` +
      `${count(one, pair.topics[0])}, and ${count(other, pair.topics[1])}. ` +
      'In none of them did Episteme find both.',
    question: pair.question(one.name, other.name),
    comparison_id: id,
    kind: 'papers',
    proof: collectProof(result, [one, other]),
    words: `${one.name} ${other.name}`,
  }))
}

function count({ name, mentions }: SharedItem, topic: Topic): string {
  // "have" and "use" lose their s only when several papers do it.
  if (mentions.length > 1) return `${mentions.length} ${HAS[topic]} ${name}`
  return `1 ${topic === 'regions' ? 'has data from' : `${HAS[topic].split(' ')[0]}s`.replace('studys', 'studies')} ${name}`
}
