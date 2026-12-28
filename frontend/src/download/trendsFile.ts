import type { TrendEvidence, TrendPaper, TrendReport, TrendRow } from '../api.ts'
import {
  countBehind,
  describeIdea,
  listIdeas,
  number,
  sayChange,
  sayChecked,
  sayGrowth,
  sayTotal,
  showShares,
  showYears,
} from '../trendWords.ts'
import {
  heading,
  keepWithNext,
  showDay,
  small,
  subheading,
  today,
  type Block,
  type FileContent,
  type Piece,
} from './content.ts'

type Result = TrendReport['result']

// All papers behind every number would fill dozens of pages.
const MOST_PAPERS = 3

/** A report about a whole field, with the papers behind its ideas and its numbers. */
export function describeTrends(report: TrendReport): FileContent {
  const { result } = report
  const { papers, periods, questions, years } = result
  const count = number(papers.length)
  const title = `Trends in “${report.words}”`
  const blocks: Block[] = [
    { kind: 'title', text: title },
    small(
      `Made with Episteme on ${today()}, from a report of ${showDay(new Date(report.made_at))}. ` +
        'No AI wrote any of this. Episteme counted words in titles and abstracts.',
    ),
    say(sayTotal(report)),
    say(`“The papers analysed” always means these ${count}.`),

    heading('Where there may be a gap'),
    small(
      'These are starting points, not proof that nobody has studied something. Episteme found them ' +
        'by counting words, so some may make no sense for your topic. Before you choose one, open ' +
        'its papers and search for newer work.',
    ),
    ...sayChecked(result).map(say),
    ...listIdeas(result).flatMap((idea): Block[] => {
      const { title: name, reason } = describeIdea(idea, result)
      const { evidence } = idea
      if (evidence.length === 0) return [subheading(name), say(reason)]
      const all = countBehind(idea)
      const some = all > evidence.length ? `${evidence.length} of these ${all} papers` : 'The papers'
      return [
        subheading(name),
        { kind: 'text', pieces: [{ text: reason }], staysWithNext: true },
        { kind: 'text', pieces: [{ text: `${some} behind this:`, isBold: true }], staysWithNext: true },
        ...showEvidence(evidence, papers),
      ]
    }),
  ]
  if (questions.length > 0) {
    blocks.push(
      heading('What authors say is still unknown'),
      keepWithNext(
        `Sentences from papers since ${periods[3].year_from}. Some authors go on to answer the ` +
          'question in the same paper, so read on before you use one.',
      ),
      ...showEvidence(questions, papers),
    )
  }
  blocks.push(
    heading('How many papers'),
    { kind: 'years', years },
    small(
      'Papers in OpenAlex for each year. The paler column was not a whole year yet when this report ' +
        'was made.',
    ),
    say(sayGrowth(years)),

    heading('Themes over time'),
    keepWithNext(
      'Each number is the share of the papers analysed from those years that mention a theme. Darker ' +
        'means more. ▲ and ▼ mark a change between the first two and the last two periods that is ' +
        'too big to be likely by chance. The other tables like this one work the same way.',
    ),
    ...showRows(result.themes, periods, 'No theme was found.'),

    heading('Methods and tools over time'),
    ...showRows(
      result.methods,
      periods,
      'No method was found in three or more of these abstracts.',
    ),
    ...showGrid(result.grid),

    heading('Datasets'),
    ...showRows(result.datasets, periods, 'No dataset was named in two or more of these abstracts.'),
    small('Many papers name their data only in the full text, so these numbers are too low.'),

    heading('Countries that the abstracts name'),
    keepWithNext(
      `${number(result.papers_with_place)} of the ${count} papers analysed name a country or one of ` +
        'its cities. This is often where the data comes from.',
    ),
    ...showRows(result.places, periods, 'No country is in enough of these abstracts to show.'),

    heading('Countries where the authors work'),
    keepWithNext(
      `From all ${number(result.total)} papers. A paper with authors in two countries counts for both.`,
    ),
    {
      kind: 'numbers',
      head: ['Papers'],
      rows: result.author_countries.map(([name, all]) => ({
        name,
        cells: [{ text: number(all) }],
      })),
    },
    ...listBehind(result),

    heading('How this works'),
    small(
      'Episteme looked for names of methods, datasets, themes and countries in each title and ' +
        'abstract, and counted the papers that have them. A paper that mentions a method may not use ' +
        'it, and a method that is only in the full text is missed. Papers without an English abstract ' +
        'are not read.',
    ),
    {
      kind: 'small',
      pieces: [
        { text: 'Paper details come from ' },
        { text: 'OpenAlex', link: 'https://openalex.org' },
        { text: '.' },
      ],
    },
  )
  return { title, parts: [{ isWide: false, blocks }] }
}

const say = (text: string): Block => ({ kind: 'text', pieces: [{ text }] })

const namePaper = ({ title, year, openalex_id }: TrendPaper): Piece[] => [
  { text: title, link: `https://openalex.org/${openalex_id}` },
  { text: ` (${year})`, isQuiet: true },
]

/** Each paper with its own words. */
const showEvidence = (evidence: TrendEvidence[], papers: TrendPaper[]): Block[] =>
  evidence.flatMap((one) => {
    const paper = papers[one.paper]
    // A title is no news below the same title.
    const quotes = one.quotes.filter((quote) => quote !== paper.title)
    return [
      { kind: 'text', pieces: namePaper(paper), staysWithNext: quotes.length > 0 } as const,
      ...quotes.map((text) => ({ kind: 'quote', text }) as const),
    ]
  })

function showRows(rows: TrendRow[], periods: Result['periods'], nothing: string): Block[] {
  if (rows.length === 0) return [small(nothing)]
  const shares = showShares(rows, periods)
  return [
    {
      kind: 'numbers',
      head: [...periods.map(showYears), 'Change'],
      rows: rows.map((row, i) => ({
        name: row.name,
        cells: [...shares[i], { text: sayChange(row) }],
      })),
    },
  ]
}

/** Which methods appear together. The columns have only the numbers of the lines, to be narrow. */
function showGrid(grid: Result['grid']): Block[] {
  if (grid.length === 0) return []
  const names = [...new Set(grid.flatMap((cell) => [cell.first, cell.second]))]
  const most = Math.max(1, ...grid.map((cell) => cell.count))
  return [
    heading('Methods mentioned together'),
    keepWithNext(
      'Each number is how many of the papers analysed mention both methods. A column has the number ' +
        'of its method, so column 1 is the method in line 1.',
    ),
    {
      kind: 'numbers',
      head: names.slice(0, -1).map((_, place) => String(place + 1)),
      rows: names.map((name, line) => ({
        name: `${line + 1}. ${name}`,
        cells: names.slice(0, -1).map((other, place) => {
          const cell = grid.find((one) => one.first === other && one.second === name)
          if (place >= line || !cell) return { text: '' }
          return { text: number(cell.count), strength: cell.count / most }
        }),
      })),
    },
  ]
}

function listBehind({ themes, methods, datasets, places, papers }: Result): Block[] {
  const groups = Object.entries({
    Themes: themes,
    'Methods and tools': methods,
    Datasets: datasets,
    Countries: places,
  }).filter(([, rows]) => rows.length > 0)
  if (groups.length === 0) return []
  return [
    heading('Papers behind the tables'),
    keepWithNext(`Up to ${MOST_PAPERS} papers for each line. The report in Episteme has more.`),
    ...groups.flatMap(([name, rows]) => [
      subheading(name),
      ...rows.flatMap((row): Block[] => [
        {
          kind: 'text',
          pieces: [
            { text: row.name, isBold: true },
            { text: `: ${row.count} of the ${number(papers.length)} papers analysed`, isQuiet: true },
          ],
          staysWithNext: true,
        },
        ...row.evidence
          .slice(0, MOST_PAPERS)
          .map((one): Block => ({ kind: 'small', pieces: namePaper(papers[one.paper]) })),
      ]),
    ]),
  ]
}
