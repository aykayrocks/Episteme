import type { Comparison, Gap, SharedItem } from './api.ts'
import type { Word } from './ExplainedText.tsx'
import { collectProof, shortName, type Compared } from './findGaps.ts'
import type { Topic } from './topics.ts'
import type { Profiles } from './useProfiles.ts'

/** One plain sentence about the compared papers, and the papers' own words behind it. */
export type Finding = { text: string; proof: Gap['proof']; word?: Word }

type Paper = Comparison['result']['papers'][number]

// A longer list would hide the things that matter.
const MOST_FOR_TOPIC = 3

const SAME: [Topic, (who: string, name: string) => string][] = [
  ['techniques', (who, name) => `${who} used ${name}.`],
  ['datasets', (who, name) => `${who} used the same kind of data: ${name}.`],
  ['metrics', (who, name) => `${who} judged their results by ${name}.`],
  ['regions', (who, name) => `${who} have data from ${name}.`],
  ['assumptions', (who, name) => `${who} assume the same: ${name}.`],
]

const NOT_SHARED: [Topic, string][] = [
  ['techniques', 'Episteme found no method that two of these papers share.'],
  ['datasets', 'Episteme found no kind of data that two of these papers share.'],
]

const papersOf = (item: SharedItem) => new Set(item.mentions.map((mention) => mention.paper_id))

/** The countries of each paper. Most papers have one. */
function placesOf(result: Compared): Map<number, SharedItem[]> {
  return new Map(
    result.papers.map(({ id }) => [id, result.topics.regions.filter((item) => papersOf(item).has(id))]),
  )
}

/** Whether the papers have data from different places. Then their scores say little about each other. */
export function areFromDifferentPlaces(result: Compared): boolean {
  return result.topics.regions.length > 1
}

/** What all these papers have, or most of them if there is nothing that all of them have. */
export function findSame(result: Compared, profiles: Profiles): Finding[] {
  const all = result.papers.length
  return SAME.flatMap(([topic, say]) => {
    const shared = result.topics[topic].filter((item) => papersOf(item).size > 1)
    const inAll = shared.filter((item) => papersOf(item).size === all)
    const inMost = shared
      .filter((item) => papersOf(item).size > all / 2)
      .toSorted((a, b) => papersOf(b).size - papersOf(a).size)
      .slice(0, 1)
    return (inAll.length > 0 ? inAll : inMost).slice(0, MOST_FOR_TOPIC).map((item) => {
      const number = papersOf(item).size
      const who = number === all ? (all === 2 ? 'Both papers' : `All ${all} papers`) : `${number} of the ${all} papers`
      return {
        text: say(who, fullName(item)),
        proof: firstQuotes(collectProof(result, [item])),
        word: explain(item, result.papers, profiles),
      }
    })
  })
}

export function findDifferent(result: Compared, profiles: Profiles): Finding[] {
  const found: Finding[] = []
  const places = placesOf(result)
  const names = result.topics.regions.map((item) => item.name)
  const known = [...places.values()].filter((items) => items.length > 0).length
  if (names.length > 1) {
    const isEachOther =
      known === result.papers.length &&
      names.length === known &&
      [...places.values()].every((items) => items.length === 1)
    // In the order of the papers, as in the table.
    const inOrder = [...new Set([...places.values()].flat().map((item) => item.name))]
    const unknown = result.papers.length - known
    found.push({
      text:
        (isEachOther
          ? `Each paper has data from a different country: ${list(inOrder)}.`
          : `The data comes from ${names.length} countries: ${list(inOrder)}.`) +
        (unknown > 0
          ? ` For ${unknown} ${unknown === 1 ? 'paper' : 'papers'}, Episteme found no country.`
          : ''),
      proof: provePlaces(result, profiles),
    })
  }
  for (const [topic, text] of NOT_SHARED) {
    const items = result.topics[topic]
    const isClear = result.papers.every(({ id }) => items.some((item) => papersOf(item).has(id)))
    if (isClear && items.every((item) => papersOf(item).size === 1)) {
      found.push({ text, proof: firstQuotes(collectProof(result, items)) })
    }
  }
  return found
}

/** What no paper has. We say it only if every paper is clear about it. */
export function findMissing(result: Compared, profiles: Profiles): Finding[] {
  if ([...placesOf(result).values()].some((items) => items.length !== 1)) return []
  const all = result.papers.length
  return [
    {
      text: `${all === 2 ? 'Neither of the 2 papers' : `None of the ${all} papers`} used data from more than one country, so none shows whether its results hold somewhere else.`,
      proof: provePlaces(result, profiles),
    },
  ]
}

function provePlaces(result: Compared, profiles: Profiles): Gap['proof'] {
  const proof = collectProof(result, result.topics.regions).map((one) => {
    const answer = profiles.get(one.paper_id)?.profile?.answers.region
    const quotes = [...one.quotes, ...(answer?.quotes ?? [])]
    // Some PDFs have a country only in the line at the top of each page, which proves little.
    const sentences = quotes.filter(({ text }) => !text.includes('doi.org'))
    return { ...one, quotes: sentences.length > 0 ? sentences : quotes }
  })
  return firstQuotes(proof)
}

/** One quote for each paper is enough. The table has the others. */
const firstQuotes = (proof: Gap['proof']) =>
  proof.map((one) => ({ ...one, quotes: one.quotes.slice(0, 1) }))

const list = (names: string[]) =>
  names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

function fullName(item: SharedItem): string {
  const short = shortName(item)
  return short ? `${item.name} (${short})` : item.name
}

/** Makes "root mean square error" and "Root Mean Squared Errors" the same. */
const stem = (name: string) => name.trim().toLowerCase().replace(/(ed|e|s)\b/g, '')

/** What a name means, if one of the papers' profiles explains it. */
function explain(item: SharedItem, papers: Paper[], profiles: Profiles): Word | undefined {
  const names = [item.name, shortName(item)].flatMap((name) => (name ? [stem(name)] : []))
  for (const { id } of papers) {
    for (const { word, meaning } of profiles.get(id)?.profile?.words ?? []) {
      // "Long Short-Term Memory (LSTM)" counts as both of its names.
      const known = word.split(/[()]/).map(stem)
      if (known.some((name) => names.includes(name))) return { word: fullName(item), meaning }
    }
  }
  return undefined
}
