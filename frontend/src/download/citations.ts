import { citePapers, Problem } from '../api.ts'
import { heading, small, type Block } from './content.ts'

/** The citations at the end of a file. A file without them is still useful, so a problem is no reason to stop. */
export async function writeCitations(paperIds: number[], title: string): Promise<Block[]> {
  if (paperIds.length === 0) return []
  try {
    const { text, incomplete, problem } = await citePapers(paperIds, 'apa')
    const notes = [
      problem && `Volumes and page numbers may be missing. ${problem}`,
      incomplete.length > 0 &&
        `Episteme does not know the authors or the year of: ${incomplete.join('; ')}. Add them yourself.`,
      'Check each citation before you hand in your work. Family names of two words are often split in the wrong place, and this text has no italics.',
    ]
    return [
      heading(title),
      ...text
        .split(/\n+/)
        .filter((one) => one.trim())
        .map((one): Block => ({ kind: 'text', pieces: [{ text: one }] })),
      ...notes.filter((note) => typeof note === 'string').map(small),
    ]
  } catch (error) {
    const why = error instanceof Problem ? ` ${error.message}` : ''
    return [heading(title), small(`Episteme could not write the citations this time.${why}`)]
  }
}
