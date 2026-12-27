import type { Paper } from '../api.ts'
import {
  aboutPaper,
  explainUnreadable,
  heading,
  lines,
  showAnswer,
  small,
  subheading,
  today,
  type Block,
  type FileContent,
  type Piece,
} from './content.ts'

const READING = { to_read: 'To read', reading: 'Reading now', finished: 'Finished' }

/** What the user wrote about the papers in one list, and the methodologies they saved. */
export function describeNotes(title: string, papers: Paper[]): FileContent {
  const count = papers.length === 1 ? '1 paper' : `${papers.length} papers`
  const blocks: Block[] = [
    { kind: 'title', text: title },
    small(`Made with Episteme on ${today()}. ${count}, with your own notes.`),
    ...papers.flatMap(describePaper),
  ]
  blocks.push(...explainUnreadable([{ isWide: false, blocks }]))
  return { title, parts: [{ isWide: false, blocks }] }
}

function describePaper(paper: Paper): Block[] {
  const { note, tags, saved_method: method, reading_status: status, reading_page: page } = paper
  const pieces: Piece[] = []
  if (status) {
    const where = status === 'reading' && page ? `, page ${page}` : ''
    pieces.push({ text: 'Reading: ', isBold: true }, { text: `${READING[status]}${where}` })
  }
  if (tags.length > 0) {
    pieces.push({ text: `${status ? '   ' : ''}Tags: `, isBold: true }, { text: tags.join(', ') })
  }
  return [
    heading(paper.title),
    ...aboutPaper(paper),
    ...(pieces.length > 0 ? [{ kind: 'text', pieces } as const] : []),
    subheading('Your note'),
    ...(note?.trim() ? lines(note) : [small('No note yet.')]),
    ...(method
      ? [subheading('Methodology you saved (written by an AI)'), ...showAnswer(method, paper, false)]
      : []),
  ]
}
