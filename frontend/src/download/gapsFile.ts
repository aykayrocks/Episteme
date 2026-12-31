import { getProfile, Problem, type Comparison, type Paper, type SavedGap } from '../api.ts'
import {
  aboutPaper,
  addressOf,
  explainUnreadable,
  heading,
  keepWithNext,
  showQuotes,
  small,
  subheading,
  today,
  type Block,
  type FileContent,
  type Piece,
} from './content.ts'

type Papers = Map<number, Paper | undefined>

/** The gaps that the user saved, each with its quotes and with links to its papers. */
export async function describeGaps(
  gaps: SavedGap[],
  comparisons: Comparison[],
): Promise<FileContent> {
  const title = 'Saved gaps'
  const known = gaps.map((gap) => ({
    gap,
    compared: comparisons.find((one) => one.id === gap.comparison_id)?.result.papers ?? [],
  }))
  // A gap has only the titles of its papers, and the link needs more.
  const ids = new Set(
    known.flatMap(({ gap, compared }) => [
      ...gap.proof.map((one) => one.paper_id),
      ...(gap.kind === 'papers' ? compared.map((one) => one.id) : []),
    ]),
  )
  const papers: Papers = new Map(
    await Promise.all([...ids].map(async (id) => [id, await findPaper(id)] as const)),
  )

  const missing = known.filter(({ gap }) => gap.kind === 'papers')
  const said = known.filter(({ gap }) => gap.kind === 'authors')
  const blocks: Block[] = [
    { kind: 'title', text: title },
    small(
      `Made with Episteme on ${today()}. These are starting points, not proof that nobody has ` +
        'studied something. Before you choose one, open its papers and search for newer work.',
    ),
    small(
      'An AI wrote the short answers that these gaps come from. It can misunderstand a paper or miss ' +
        'something, so check the quotes. The lines with a blue edge are the papers’ own words.',
    ),
  ]
  if (missing.length > 0) {
    blocks.push(
      heading('What the papers you compared did not do'),
      keepWithNext('Each gap is only about the papers analysed, not about the whole field.'),
      ...missing.flatMap(({ gap, compared }) => showMissing(gap, compared, papers)),
    )
  }
  if (said.length > 0) {
    blocks.push(
      heading('What the authors say is missing'),
      ...said.flatMap(({ gap }) => showSaid(gap, papers)),
    )
  }
  blocks.push(...explainUnreadable([{ isWide: false, blocks }]))
  return { title, parts: [{ isWide: false, blocks }] }
}

/** Only reads what Episteme already has. A paper that was removed keeps its title in the file. */
async function findPaper(id: number): Promise<Paper | undefined> {
  try {
    return (await getProfile(id)).paper
  } catch (error) {
    if (error instanceof Problem && error.code === 'not_found') return undefined
    throw error
  }
}

const line = (name: string, text: string): Block => ({
  kind: 'text',
  pieces: [{ text: `${name}: `, isBold: true }, { text }],
})

const namePaper = (id: number, title: string, papers: Papers): Piece => {
  const paper = papers.get(id)
  return { text: title, link: paper && addressOf(paper) }
}

function showMissing(
  gap: SavedGap,
  compared: Comparison['result']['papers'],
  papers: Papers,
): Block[] {
  const blocks: Block[] = [
    subheading(gap.title),
    { kind: 'text', pieces: [{ text: gap.why }] },
    line('You could ask', gap.question),
    ...gap.proof.flatMap(({ paper_id: id, title, quotes }): Block[] => [
      { kind: 'text', pieces: [namePaper(id, title, papers)], staysWithNext: true },
      ...showQuotes(quotes, papers.get(id)),
    ]),
  ]
  // The others belong to "none of the papers" too, although nothing in them has a quote.
  const others = compared.filter(({ id }) => gap.proof.every((one) => one.paper_id !== id))
  if (others.length === 0) return blocks
  const names = others.flatMap(({ id, title }, i): Piece[] => [
    { text: i === 0 ? 'Also among the papers analysed, without a quote here: ' : '; ' },
    namePaper(id, title, papers),
  ])
  return [...blocks, { kind: 'small', pieces: names }]
}

function showSaid({ title, question, why, proof }: SavedGap, papers: Papers): Block[] {
  const [{ paper_id: id, quotes }] = proof
  const paper = papers.get(id)
  return [
    subheading(title),
    ...(paper ? aboutPaper(paper) : []),
    line('To study next', question || 'Not stated.'),
    line('What this study left out', why || 'Not stated.'),
    ...showQuotes(quotes, paper),
  ]
}
