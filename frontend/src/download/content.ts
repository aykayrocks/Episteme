import type { Answer, Paper, Quote } from '../api.ts'
import { UNREADABLE } from '../api.ts'
import { listAuthors } from '../authors.ts'
import { placeOf } from '../quotePlace.ts'

// What is in a file, whatever its type. word.ts and pdf.ts both write it, so the two always say
// the same.

/** A piece of a line. */
export type Piece = { text: string; isBold?: boolean; isQuiet?: boolean; link?: string }

export type Block =
  | { kind: 'title' | 'heading' | 'subheading'; text: string }
  // staysWithNext keeps a line on the page of what follows, as a heading does by itself.
  | { kind: 'text' | 'small'; pieces: Piece[]; staysWithNext?: boolean }
  // A paper's own words, and where they stand, unless the line above says that.
  | { kind: 'quote'; text: string; from?: Piece }
  | { kind: 'table'; head: Piece[]; rows: { name: string; cells: string[] }[] }
  // Short numbers. A cell with a strength, from 0 to 1, has a colour behind it.
  | { kind: 'numbers'; head: string[]; rows: { name: string; cells: NumberCell[] }[] }
  | { kind: 'years'; years: Year[] }

export type NumberCell = { text: string; strength?: number }

/** One column of the picture. The last year is paler, because it was not over yet. */
export type Year = { year: number; papers: number }

export type FileContent = {
  title: string
  // A wide part is on pages that lie on their side, so that a table fits.
  parts: { isWide: boolean; blocks: Block[] }[]
}

export const FOOT = 'Made with Episteme'

export const heading = (text: string): Block => ({ kind: 'heading', text })
export const subheading = (text: string): Block => ({ kind: 'subheading', text })
export const small = (text: string): Block => ({ kind: 'small', pieces: [{ text }] })

/** A line that introduces what follows, so it stays on the same page. */
export const keepWithNext = (text: string): Block => ({
  kind: 'small',
  pieces: [{ text }],
  staysWithNext: true,
})

/** The user's own lines, one paragraph for each. */
export const lines = (text: string): Block[] =>
  text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => ({ kind: 'text', pieces: [{ text: line }] }))

export const today = () => showDay(new Date())

export const showDay = (day: Date) =>
  day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** Where anyone can find a paper. A PDF that only the user has may have no address. */
export const addressOf = (paper: Paper): string | undefined =>
  paper.doi ? `https://doi.org/${paper.doi}` : (paper.url ?? undefined)

/** Authors, year and journal, with a link to the paper. */
export function aboutPaper(paper: Paper): Block[] {
  const facts = [listAuthors(paper.authors), paper.year, paper.venue].filter(Boolean).join(' · ')
  const link = addressOf(paper)
  const pieces: Piece[] = []
  if (facts) pieces.push({ text: facts, isQuiet: true })
  if (link) pieces.push({ text: `${facts ? '  ' : ''}Open the paper`, link })
  const blocks: Block[] = pieces.length > 0 ? [{ kind: 'text', pieces }] : []
  if (paper.is_retracted) {
    const text = 'Retracted: this paper was withdrawn. Do not rely on it.'
    blocks.push({ kind: 'text', pieces: [{ text, isBold: true }] })
  }
  return blocks
}

/** An answer in one line, as in a table. */
export function sayAnswer(answer: Answer, isAbstract: boolean): string {
  if (answer.state === 'found') return answer.text
  if (answer.state === 'not_stated') return `Not stated${isAbstract ? ' in the abstract' : ''}.`
  return 'Not confirmed. The AI gave an answer, but Episteme could not find its proof in the paper.'
}

/** An answer with the paper's own sentences behind it. */
export function showAnswer(answer: Answer, paper: Paper, isAbstract: boolean): Block[] {
  const text = sayAnswer(answer, isAbstract)
  if (answer.state !== 'found') return [small(text)]
  return [
    { kind: 'text', pieces: [{ text }], staysWithNext: answer.quotes.length > 0 },
    ...showQuotes(answer.quotes, paper),
  ]
}

export function showQuotes(quotes: Quote[], paper: Paper | undefined): Block[] {
  return quotes.map((quote) => {
    const { place, section } = placeOf(quote)
    return showQuote(quote.text, place + section, paper)
  })
}

export const showQuote = (text: string, from: string, paper: Paper | undefined): Block => ({
  kind: 'quote',
  text,
  from: { text: from, link: paper && addressOf(paper) },
})

/** Explains the sign for a symbol that Episteme could not read, if it is in the file. */
export function explainUnreadable(parts: FileContent['parts']): Block[] {
  if (!JSON.stringify(parts).includes(UNREADABLE)) return []
  const text = `${UNREADABLE} is a symbol that Episteme could not read. Look it up in the paper before you use a number.`
  return [small(text)]
}

// A PDF can hold signs that no Word or Excel file may have. One of them would break the whole file.
const FORBIDDEN = /(?![\t\r\n])\p{Cc}|[\ufffe\uffff]/gu

// Signs without a shape, such as a place where a word may break. A PDF would have no letter for them.
const INVISIBLE = /\u00ad|\u034f|\u200b|\u2060|\ufe0e|\ufe0f|\ufeff/g

/** A text that every type of file can have, on one line. */
export const clean = (text: string) =>
  text
    .toWellFormed()
    .replace(FORBIDDEN, '')
    .replace(INVISIBLE, '')
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .normalize('NFC')

/** Keeps "Page 4 of the PDF" on one line. */
export const holdTogether = (piece: Piece): Piece => ({
  ...piece,
  text: piece.text.length < 60 ? piece.text.replaceAll(' ', '\u00a0') : piece.text,
})
