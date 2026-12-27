import type { ReactNode } from 'react'
import { AnswerText } from './AnswerText.tsx'
import type { Comparison } from './api.ts'
import { Proof } from './Proof.tsx'
import { findDifferent, findMissing, findSame, type Finding } from './sayInWords.ts'
import type { Profiles } from './useProfiles.ts'

type Props = { result: Comparison['result']; profiles: Profiles }

/** What the papers have in common, how they differ and what is missing, in plain sentences. */
export function Overall({ result, profiles }: Props) {
  const { papers } = result
  const withPdf = new Set(papers.filter((paper) => paper.has_pdf).map((paper) => paper.id))
  const abstracts = papers.filter((paper) => paper.source === 'abstract').length
  const same = findSame(result, profiles)
  const different = findDifferent(result, profiles)
  const show = (findings: Finding[]) =>
    findings.map((finding) => <Sentence key={finding.text} finding={finding} withPdf={withPdf} />)
  return (
    <section aria-labelledby="overall">
      <h2 className="page-title" id="overall">
        Overall comparison
      </h2>
      <p>
        This is only about these {papers.length} papers. Click a sentence to see the papers’ own
        words, and what a dotted word means.
      </p>
      {abstracts > 0 && (
        <p className="facts">
          Episteme read only the abstract of {abstracts} of these papers. The full papers may say
          more.
        </p>
      )}
      <Group title="The same">
        {same.length > 0 ? (
          show(same)
        ) : (
          <p>Episteme found nothing that most of these papers have in common.</p>
        )}
      </Group>
      {different.length > 0 && <Group title="Different">{show(different)}</Group>}
      <Group title="Missing">
        {show(findMissing(result, profiles))}
        <OwnLimits result={result} profiles={profiles} />
      </Group>
    </section>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="overall">
      <h3>{title}</h3>
      <div>{children}</div>
    </div>
  )
}

function Sentence({ finding, withPdf }: { finding: Finding; withPdf: Set<number> }) {
  const { text, proof, word } = finding
  const [before, after] = word ? text.split(word.word) : [text, '']
  return (
    <details className="sentence">
      <summary>
        <span>
          {before}
          {word && <span className="explained-word">{word.word}</span>}
          {after}
        </span>
      </summary>
      {word && (
        <p className="meaning">
          <strong>{word.word}</strong>: {word.meaning}
        </p>
      )}
      <Proof proof={proof} withPdf={withPdf} showsAll />
    </details>
  )
}

/** What the authors themselves call missing. */
function OwnLimits({ result: { papers }, profiles }: Props) {
  const found = papers.flatMap(({ id }) => {
    const reply = profiles.get(id)
    const limits = reply?.profile?.answers.limitations
    return reply && limits?.state === 'found' ? [{ paper: reply.paper, limits }] : []
  })
  if (found.length === 0) return <p>Episteme found no paper that names its own limits.</p>
  return (
    <>
      <p className="sentence-like">
        {found.length} of the {papers.length} papers {found.length === 1 ? 'says' : 'say'} what
        {found.length === 1 ? ' its' : ' their'} own study is missing:
      </p>
      <ul className="own-limits">
        {found.map(({ paper, limits }) => (
          <li key={paper.id}>
            <a href={`#paper/${paper.id}`}>{paper.title}</a>
            {paper.year && ` (${paper.year})`}
            <AnswerText answer={limits} paper={paper} />
          </li>
        ))}
      </ul>
    </>
  )
}
