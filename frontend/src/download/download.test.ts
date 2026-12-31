import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as fontkit from 'fontkit'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadTrends, samples } from '../../demo/samples.ts'
import type { Answer, Paper, ProfileReply, SavedGap } from '../api.ts'
import { nameShortly } from '../authors.ts'
import { findGaps } from '../findGaps.ts'
import { nameFile } from '../saveFile.ts'
import type { Profiles } from '../useProfiles.ts'
import { describeComparison } from './comparisonFile.ts'
import { clean, type Block, type FileContent } from './content.ts'
import { tint } from './drawing.ts'
import { describeGaps } from './gapsFile.ts'
import { chooseFonts, findImpossible } from './letters.ts'
import { describeNotes } from './notesFile.ts'
import { describeProfile } from './profileFile.ts'
import { describeTrends } from './trendsFile.ts'
import { writeWord } from './word.ts'

const { comparison } = samples
const [first, second] = comparison.result.papers.map(({ id }) => id)

function replyOf(id: number): ProfileReply {
  const { profile, questions } = samples.profiles[id]
  const facts = samples.papers.find((one) => one.id === id)!
  const paper = { ...facts, notes: [], tags: [], saved_method: null } as unknown as Paper
  return { paper, profile, questions, is_outdated: false }
}
const profiles: Profiles = new Map(comparison.result.papers.map(({ id }) => [id, replyOf(id)]))

const blocksOf = ({ parts }: FileContent) => parts.flatMap((part) => part.blocks)
const quotesOf = (blocks: Block[]) => blocks.flatMap((one) => (one.kind === 'quote' ? [one] : []))
const textOf = (content: FileContent) => JSON.stringify(content)

let citing: () => Response
let asked: string[]
// A paper that the user removed.
let gone: string | undefined

beforeEach(() => {
  asked = []
  gone = undefined
  citing = () => Response.json({ text: 'One (2020).\n\nTwo (2021).', incomplete: [], problem: null })
  vi.stubGlobal('fetch', (address: string) => {
    asked.push(address)
    const id = address.match(/^\/api\/papers\/(\d+)\/profile$/)?.[1]
    if (id && id === gone) {
      const detail = { code: 'not_found', message: 'Gone.' }
      return Promise.resolve(Response.json({ detail }, { status: 404 }))
    }
    if (id) return Promise.resolve(Response.json(replyOf(Number(id))))
    return Promise.resolve(citing())
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test('a profile has every quote, a link to the paper, the questions and the notes', async () => {
  const { paper, profile, questions } = replyOf(second)
  const content = await describeProfile({
    paper,
    profile: profile!,
    questions,
    notes: ['Too short.\nAsk about it.', 'Read again.'],
  })
  const answers = [...Object.values(profile!.answers), ...questions.map((one) => one.answer)]
  const expected = answers.flatMap((answer) => answer.quotes.map((quote) => quote.text))
  const quotes = quotesOf(blocksOf(content))
  expect(quotes.map((one) => one.text)).toEqual(expected)
  expect(quotes[0].from).toEqual({
    text: 'Page 1 of the PDF',
    link: `https://doi.org/${paper.doi}`,
  })
  expect(textOf(content)).toContain('An AI can misunderstand a paper')
  expect(blocksOf(content)).toContainEqual({ kind: 'text', pieces: [{ text: 'Ask about it.' }] })
  expect(textOf(content)).toContain('Read again.')
  // Only the citations need the backend, and nothing asks an AI.
  expect(asked).toEqual(['/api/citations'])
})

test('an answer without proof stays out of the file', async () => {
  const { paper, profile } = replyOf(first)
  const findings: Answer = { state: 'unconfirmed', text: 'It cures all.', quotes: [] }
  const text = textOf(
    await describeProfile({
      paper,
      profile: { ...profile!, answers: { ...profile!.answers, findings } },
      questions: [],
      notes: [],
    }),
  )
  expect(text).not.toContain('It cures all.')
  expect(text).toContain('could not find its proof')
  expect(text).not.toContain('Your notes')
})

test('a file is still made when the citations fail', async () => {
  citing = () => Response.json({ detail: { code: 'busy', message: 'It is busy.' } }, { status: 503 })
  const { paper, profile } = replyOf(first)
  const content = await describeProfile({ paper, profile: profile!, questions: [], notes: [] })
  expect(textOf(content)).toContain('could not write the citations this time. It is busy.')
})

test('a comparison keeps its quotes and says what it is about', async () => {
  const content = await describeComparison(comparison.result, profiles)
  expect(textOf(content)).toContain('only about the 5 papers analysed, not about the whole field')
  const table = blocksOf(content).find((one) => one.kind === 'table')!
  expect(table.head).toHaveLength(5)
  expect(table.rows).toHaveLength(11)
  const texts = new Set(quotesOf(blocksOf(content)).map((one) => one.text))
  for (const reply of profiles.values()) {
    for (const { quotes } of Object.values(reply!.profile!.answers)) {
      for (const quote of quotes) expect(texts).toContain(quote.text)
    }
  }
})

test('many papers get several tables, and a removed paper keeps its title', async () => {
  const one = comparison.result.papers[0]
  const papers = Array.from({ length: 12 }, (_, i) => ({ ...one, id: 1000 + i, title: `Paper ${i}` }))
  const content = await describeComparison({ ...comparison.result, papers }, new Map())
  const tables = blocksOf(content).flatMap((block) => (block.kind === 'table' ? [block] : []))
  expect(tables.map((table) => table.head.length)).toEqual([4, 4, 4])
  expect(tables[2].rows[0].cells).toEqual(Array(4).fill('No profile.'))
  expect(textOf(content)).toContain('Paper 11')
  expect(asked).toEqual([])
})

test('the notes have the tags, the reading progress and the saved methodology', () => {
  const { paper, profile } = replyOf(first)
  const methodology = profile!.answers.methodology
  const text = textOf(
    describeNotes('My papers and notes', [
      {
        ...paper,
        notes: [
          { id: 2, text: 'Few regions.', written_at: '2026-12-28T10:00:00Z' },
          { id: 1, text: 'Read again.', written_at: null },
        ],
        tags: ['thesis', 'maps'],
        reading_status: 'reading',
        saved_method: methodology,
      },
      { ...paper, id: 99, title: 'Other', reading_status: null },
    ]),
  )
  const parts = ['2 papers', 'thesis, maps', 'Reading now', 'No notes yet.']
  for (const part of [...parts, 'Few regions.', 'Dec 28, 2026', 'Read again.']) {
    expect(text).toContain(part)
  }
  expect(text).toContain(JSON.stringify(methodology.quotes[0].text))
})

test('a trends report keeps its careful words, its numbers and the papers behind them', async () => {
  const { report } = await loadTrends()
  const { result } = report
  const content = describeTrends(report)
  const text = textOf(content)
  expect(content.title).toBe(`Trends in “${report.words}”`)
  expect(text).toContain('starting points, not proof that nobody has studied something')
  expect(text).toContain('No AI wrote any of this')
  const quotes = quotesOf(blocksOf(content)).map((one) => one.text)
  for (const { paper, quotes: own } of [...result.ideas, { evidence: result.questions }].flatMap(
    (one) => one.evidence,
  )) {
    expect(text).toContain(`https://openalex.org/${result.papers[paper].openalex_id}`)
    for (const quote of own) if (quote !== result.papers[paper].title) expect(quotes).toContain(quote)
  }
  const tables = blocksOf(content).flatMap((one) => (one.kind === 'numbers' ? [one] : []))
  for (const { head, rows } of tables) {
    for (const { cells } of rows) expect(cells).toHaveLength(head.length)
  }
  expect(tables[0].rows.map((row) => row.name)).toEqual(result.themes.map((row) => row.name))
  expect(asked).toEqual([])
})

test('an old trends report leaves out the ideas that Episteme no longer suggests', async () => {
  const { report } = await loadTrends()
  const idea = { ...report.result.ideas[0], kind: 'combination' as const, names: ['Old', 'pair'] }
  const result = { ...report.result, ideas: [idea], ideas_dropped: null }
  const text = textOf(describeTrends({ ...report, result }))
  expect(text).toContain('from before Episteme checked its ideas')
  expect(text).not.toContain('Old together with')
})

test('saved gaps have their quotes and links, and say which papers they are about', async () => {
  const [found] = findGaps(comparison)
  const { paper, profile } = replyOf(second)
  const said: SavedGap = {
    id: 2,
    title: paper.title,
    question: 'Study more cities.',
    why: '',
    comparison_id: comparison.id,
    kind: 'authors',
    proof: [
      { paper_id: second, title: paper.title, quotes: profile!.answers.limitations.quotes },
    ],
  }
  gone = String(first)
  const content = await describeGaps([said, { ...found, id: 1 }], [comparison])
  const text = textOf(content)
  expect(text).toContain('only about the papers analysed, not about the whole field')
  expect(text).toContain(found.title)
  for (const { title } of comparison.result.papers) expect(text).toContain(title)
  expect(text).toContain('Study more cities.')
  expect(text).toContain('Not stated.')
  expect(quotesOf(blocksOf(content)).map((one) => one.text)).toEqual(
    [...found.proof, ...said.proof].flatMap((one) => one.quotes.map((quote) => quote.text)),
  )
  // A removed paper keeps its title, and only its link is gone.
  expect(text).toContain(JSON.stringify({ text: comparison.result.papers[0].title }))
  expect(text).toContain(`https://doi.org/${paper.doi}`)
  // It reads what Episteme already has, so it uses no Gemini request.
  expect(asked.every((address) => address.endsWith('/profile'))).toBe(true)
})

test('a saved gap also names the papers that it has no quote from', async () => {
  const [found] = findGaps(comparison)
  const quoted = { ...found, id: 1, proof: found.proof.slice(0, 1) }
  const text = textOf(await describeGaps([quoted], [comparison]))
  expect(text).toContain('Also among the papers analysed, without a quote here: ')
  for (const { title } of comparison.result.papers) expect(text).toContain(title)
})

test('the colour behind a number goes from white to a pale blue', () => {
  expect(tint(0)).toBe('FFFFFF')
  expect(tint(1)).toBe('91B6C2')
})

test('Word gets a real file, even from a text with forbidden signs', async () => {
  const file = await writeWord(describeNotes('Bad \u0000\ud800 signs', [replyOf(first).paper]))
  const bytes = new Uint8Array(await file.arrayBuffer())
  // Every Word file is a ZIP file, and those start with PK.
  expect(String.fromCharCode(...bytes.slice(0, 2))).toBe('PK')
  expect(clean('a\u0000b\u000bc\u00ad\nd')).toBe('abc d')
})

test('two papers never get the same short name', () => {
  const paper = { title: 'T', authors: ['Li Wang', 'A B', 'C D'], year: 2021 }
  const names = nameShortly([
    { id: 1, ...paper },
    { id: 2, ...paper },
    { id: 3, ...paper, authors: ['Li Wang', 'Ana Silva'], year: null },
    { id: 4, ...paper, authors: [] },
  ])
  expect([...names.values()]).toEqual([
    'Wang and others, 2021a',
    'Wang and others, 2021b',
    'Wang and Silva, no year',
    '“T”, 2021',
  ])
})

test('a file name has no signs that Windows refuses', () => {
  expect(nameFile('What: a/b "test"? ')).toBe('Episteme - What a b test')
  expect(nameFile('x'.repeat(300))).toHaveLength(91)
  expect(nameFile('???')).toBe('Episteme - download')
})

const has = (path: string) => {
  const font = fontkit.create(readFileSync(join('node_modules', path)))
  if (!('hasGlyphForCodePoint' in font)) throw new Error('Not one font')
  return (letter: number) => font.hasGlyphForCodePoint(letter)
}

test('the PDF fonts have the letters of the samples, and we notice those they lack', () => {
  const roboto = has('pdfmake/fonts/Roboto/Roboto-Regular.ttf')
  const italic = has('pdfmake/fonts/Roboto/Roboto-Italic.ttf')
  const dejaVu = has('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')
  expect(findImpossible(clean(JSON.stringify(samples)), [roboto, dejaVu])).toEqual([])
  // The PDF looks for a letter in the upright font only, so the quotes need the same ones.
  const all = Array.from({ length: 0xffff }, (_, letter) => letter)
  expect(all.filter((letter) => roboto(letter) && !italic(letter))).toEqual([])
  expect(findImpossible('PM₂.₅ μg 你好 你 שלום', [roboto, dejaVu])).toEqual(['你', '好', ...'שלום'])
  expect(chooseFonts('a ⇓ b', roboto)).toEqual([
    { text: 'a ', isUsual: true },
    { text: '⇓', isUsual: false },
    { text: ' b', isUsual: true },
  ])
})
