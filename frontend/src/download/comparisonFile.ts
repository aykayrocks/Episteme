import { makerOf, type Comparison, type Paper, type Profile } from '../api.ts'
import { nameShortly } from '../authors.ts'
import { COMPARED_PARTS } from '../profileParts.ts'
import {
  areFromDifferentPlaces,
  findDifferent,
  findMissing,
  findSame,
  type Finding,
} from '../sayInWords.ts'
import type { Profiles } from '../useProfiles.ts'
import { writeCitations } from './citations.ts'
import {
  addressOf,
  explainUnreadable,
  heading,
  sayAnswer,
  showQuote,
  showQuotes,
  small,
  subheading,
  today,
  type Block,
  type FileContent,
} from './content.ts'

type Result = Comparison['result']

/** One column of the table. A paper that was removed after the comparison has only a title. */
export type Column = { id: number; title: string; name: string; paper?: Paper; profile?: Profile }

// More columns would be too narrow to read, even on a wide page.
const MOST_COLUMNS = 5

export function listColumns({ papers }: Result, profiles: Profiles): Column[] {
  const known = papers.map(({ id, title }) => {
    const reply = profiles.get(id)
    return { id, title, paper: reply?.paper, profile: reply?.profile ?? undefined }
  })
  const names = nameShortly(
    known.map(({ id, title, paper }) => paper ?? { id, title, authors: [], year: null }),
  )
  return known.map((one) => ({ ...one, name: names.get(one.id) ?? one.title }))
}

export const answerOf = ({ profile }: Column, part: string): string =>
  profile ? sayAnswer(profile.answers[part], profile.source.kind === 'abstract') : 'No profile.'

/** What every file about a comparison has to say about itself. */
export function explainComparison(result: Result): string[] {
  const { papers, model } = result
  const abstracts = papers.filter((paper) => paper.source === 'abstract').length
  return [
    `Made with Episteme on ${today()}. This is only about the ${papers.length} papers analysed, not about the whole field.`,
    `${makerOf(model)} AI (${model}) decided which words mean the same thing. An AI also wrote the short answers. It can misunderstand a paper or miss something, so check the quotes.`,
    ...(abstracts > 0
      ? [
          `Episteme read only the abstract of ${abstracts} of these papers. The full papers may say more.`,
        ]
      : []),
    ...(areFromDifferentPlaces(result)
      ? [
          'Each paper tested on its own data, so a higher score does not mean a better method.',
        ]
      : []),
  ]
}

/** A comparison: what it adds up to, the table, and the quotes behind the table. */
export async function describeComparison(
  result: Result,
  profiles: Profiles,
): Promise<FileContent> {
  const columns = listColumns(result, profiles)
  const title = `Comparison of ${columns.length} papers`
  const quotes: Block[] = [
    heading('The quotes behind the table'),
    ...listQuotes(columns),
    ...(await writeCitations(
      columns.filter((one) => one.paper).map((one) => one.id),
      'The papers in APA style',
    )),
  ]
  const parts = [
    { isWide: false, blocks: [{ kind: 'title', text: title }, ...sumUp(result, profiles, columns)] },
    { isWide: true, blocks: drawTables(columns) },
    { isWide: false, blocks: quotes },
  ] satisfies FileContent['parts']
  quotes.push(...explainUnreadable(parts))
  return { title, parts }
}

function sumUp(result: Result, profiles: Profiles, columns: Column[]): Block[] {
  const same = findSame(result, profiles)
  const different = findDifferent(result, profiles)
  const limited = columns.filter((one) => one.profile?.answers.limitations.state === 'found').length
  const show = (findings: Finding[]) =>
    findings.flatMap((finding) => showFinding(finding, columns))
  return [
    ...explainComparison(result).map(small),
    small('The lines with a blue edge are the papers’ own words.'),
    heading('The papers'),
    ...columns.map(
      ({ name, title, paper }): Block => ({
        kind: 'text',
        pieces: [
          { text: `${name}. `, isBold: true },
          { text: title, link: paper && addressOf(paper) },
        ],
      }),
    ),
    heading('The same'),
    ...(same.length > 0
      ? show(same)
      : [small('Episteme found nothing that most of these papers have in common.')]),
    ...(different.length > 0 ? [heading('Different'), ...show(different)] : []),
    heading('Missing'),
    ...show(findMissing(result, profiles)),
    small(
      limited > 0
        ? `${limited} of the ${columns.length} papers ${limited === 1 ? 'says what its' : 'say what their'} own study is missing. See “${COMPARED_PARTS.limitations}” in the table.`
        : 'Episteme found no paper that names its own limits.',
    ),
  ]
}

function showFinding({ text, proof }: Finding, columns: Column[]): Block[] {
  const quotes = proof.flatMap((one) => {
    const column = columns.find(({ id }) => id === one.paper_id)
    return one.quotes.map((quote) =>
      showQuote(
        quote.text,
        `${column?.name ?? one.title}${quote.page === null ? '' : `, page ${quote.page}`}`,
        column?.paper,
      ),
    )
  })
  const said: Block = {
    kind: 'text',
    pieces: [{ text, isBold: true }],
    staysWithNext: quotes.length > 0,
  }
  return [said, ...quotes]
}

function drawTables(columns: Column[]): Block[] {
  // Equal tables read better than a full one and a rest of one paper.
  const count = Math.ceil(columns.length / MOST_COLUMNS)
  const size = Math.ceil(columns.length / count)
  return Array.from({ length: count }, (_, i) => columns.slice(i * size, (i + 1) * size)).flatMap(
    (some, i): Block[] => [
      heading(
        count === 1
          ? 'Side by side'
          : `Side by side, papers ${i * size + 1} to ${i * size + some.length}`,
      ),
      {
        kind: 'table',
        head: some.map(({ name, paper }) => ({ text: name, link: paper && addressOf(paper) })),
        rows: Object.entries(COMPARED_PARTS).map(([part, title]) => ({
          name: title,
          cells: some.map((one) => answerOf(one, part)),
        })),
      },
    ],
  )
}

function listQuotes(columns: Column[]): Block[] {
  return Object.entries(COMPARED_PARTS).flatMap(([part, title]) => {
    const quoted = columns.flatMap(({ name, paper, profile }): Block[] => {
      const answer = profile?.answers[part]
      if (answer?.state !== 'found' || answer.quotes.length === 0) return []
      return [
        { kind: 'text', pieces: [{ text: name, isBold: true }], staysWithNext: true },
        ...showQuotes(answer.quotes, paper),
      ]
    })
    return quoted.length > 0 ? [subheading(title), ...quoted] : []
  })
}
