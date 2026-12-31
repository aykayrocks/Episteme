import { makerOf, type Paper, type Profile, type Question } from '../api.ts'
import { PART_TITLES, READ_FROM } from '../profileParts.ts'
import { writeCitations } from './citations.ts'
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
} from './content.ts'

type Given = { paper: Paper; profile: Profile; questions: Question[]; notes: string[] }

/** One paper: its profile, the user's questions and the user's notes. */
export async function describeProfile({
  paper,
  profile,
  questions,
  notes,
}: Given): Promise<FileContent> {
  const { source, model } = profile
  const isAbstract = source.kind === 'abstract'
  const blocks: Block[] = [
    { kind: 'title', text: paper.title },
    ...aboutPaper(paper),
    small(
      `${`Made with Episteme on ${today()}. `}${makerOf(model)} AI (${model}) wrote the short answers from ` +
        `${READ_FROM[source.kind]}${source.is_partial ? ', of which it read only a part' : ''}. ` +
        'The lines with a blue edge are the paper’s own words. An AI can misunderstand a paper, ' +
        'so check the paper before you use an answer or a number.',
    ),
    heading('Profile'),
    ...Object.entries(PART_TITLES).flatMap(([part, title]) => [
      subheading(title),
      ...showAnswer(profile.answers[part], paper, isAbstract),
    ]),
  ]
  if (questions.length > 0) {
    blocks.push(
      heading('Questions you asked'),
      ...questions.flatMap((question) => [
        subheading(question.text),
        ...showAnswer(question.answer, paper, question.source.kind === 'abstract'),
      ]),
    )
  }
  const written = notes.filter((note) => note.trim())
  if (written.length > 0) blocks.push(heading('Your notes'), ...written.flatMap(lines))
  blocks.push(...(await writeCitations([paper.id], 'How to cite this paper (APA)')))
  blocks.push(...explainUnreadable([{ isWide: false, blocks }]))
  return { title: paper.title, parts: [{ isWide: false, blocks }] }
}
