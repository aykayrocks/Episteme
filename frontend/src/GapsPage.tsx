import { useEffect, useState } from 'react'
import { AnswerText } from './AnswerText.tsx'
import {
  forgetGap,
  getProfile,
  listGaps,
  Problem,
  saveGap,
  searchPapers,
  type Answer,
  type Gap,
  type Paper,
  type SavedGap,
  type SearchReply,
} from './api.ts'
import { findGaps, type FoundGap } from './findGaps.ts'
import { Proof } from './Proof.tsx'
import { EMPTY_FORM } from './searchForm.ts'
import { useComparison } from './useComparison.ts'

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

/** The two places to look for a gap. They are two pages, so that each has its own address. */
export function GapTabs({ page }: { page: 'mine' | 'field' }) {
  return (
    <div className="page-head">
      <h2 className="page-title">Where there may be a gap</h2>
      <nav className="tabs" aria-label="Where to look for gaps">
        <a href="#gaps" aria-current={page === 'mine' ? 'page' : undefined}>
          In your papers
        </a>
        <a href="#trends" aria-current={page === 'field' ? 'page' : undefined}>
          In the whole field
        </a>
      </nav>
    </div>
  )
}

/** Possible gaps in one comparison, or in the newest one if no ID is given. */
export function GapsPage({ id }: { id: number | null }) {
  const { comparison, isLoading, problem } = useComparison(id)
  const [saved, setSaved] = useState<SavedGap[]>([])
  const [saveProblem, setSaveProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    listGaps()
      .then((all) => isOpen && setSaved(all))
      .catch((error: unknown) => isOpen && setSaveProblem(explain(error)))
    return () => {
      isOpen = false
    }
  }, [])

  if (isLoading) return <p role="status">Loading…</p>
  if (problem) return <p className="problem">{problem}</p>
  if (!comparison) {
    return (
      <section className="panel">
        <h3>Compare some papers first</h3>
        <p>
          Episteme looks for gaps in papers that you have compared. Tick at least two papers in{' '}
          <a href="#question">Question</a>, then go to <a href="#compare">Compare</a>. To look at a whole
          topic instead, choose “In the whole field” above. That needs no Gemini key.
        </p>
      </section>
    )
  }

  const { papers } = comparison.result
  const withPdf = new Set(papers.filter((paper) => paper.has_pdf).map((paper) => paper.id))
  const gaps = findGaps(comparison)
  const abstracts = papers.filter((paper) => paper.source === 'abstract').length

  function toggle(gap: Gap) {
    const old = saved.find(
      (one) => one.title === gap.title && one.comparison_id === gap.comparison_id,
    )
    const { title, why, question, comparison_id, proof } = gap
    setSaveProblem('')
    const work = old
      ? forgetGap(old.id).then(() => setSaved((all) => all.filter((one) => one !== old)))
      : saveGap({ title, why, question, comparison_id, proof }).then((one) =>
          setSaved((all) => [one, ...all]),
        )
    work.catch((error: unknown) => setSaveProblem(explain(error)))
  }
  const isSaved = (title: string) =>
    saved.some((one) => one.title === title && one.comparison_id === comparison.id)

  return (
    <>
      <p>
        From your comparison of <a href={`#comparison/${comparison.id}`}>{papers.length} papers</a>.
        These are starting points, not proof that nobody has studied something. This page uses no
        Gemini requests.
      </p>
      {abstracts > 0 && (
        <p className="facts">
          Episteme read only the abstract of {abstracts} of these papers. The full papers may say
          more, so check them first.
        </p>
      )}
      {saveProblem && (
        <p className="problem" role="alert">
          {saveProblem}
        </p>
      )}

      <h3 className="section-title">Things that never meet in your papers</h3>
      {gaps.length === 0 && (
        <p>
          Nothing stands out. These papers have too little in common, or too much is unclear in them.
          Add more papers on the same topic and compare again.
        </p>
      )}
      {gaps.map((gap) => (
        <article key={gap.title} className="gap">
          <div>
            <h4>{gap.title}</h4>
            <p>{gap.why}</p>
            <p>
              <strong>A question to explore:</strong> {gap.question}
            </p>
            <LookOutside gap={gap} />
            <button
              type="button"
              aria-pressed={isSaved(gap.title)}
              aria-label={`Save for later: ${gap.title}`}
              onClick={() => toggle(gap)}
            >
              {isSaved(gap.title) ? 'Saved' : 'Save for later'}
            </button>
          </div>
          <div>
            <p className="facts">
              Proof from {gap.proof.length} {gap.proof.length === 1 ? 'paper' : 'papers'}
            </p>
            <Proof proof={gap.proof} withPdf={withPdf} />
          </div>
        </article>
      ))}

      <OpenQuestions key={comparison.id} paperIds={papers.map((paper) => paper.id)} />
    </>
  )
}

/** Searches all of OpenAlex for a gap, only when the user asks, because searches are limited. */
function LookOutside({ gap }: { gap: FoundGap }) {
  const [reply, setReply] = useState<SearchReply | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState('')

  function look() {
    setIsBusy(true)
    setProblem('')
    searchPapers({ ...EMPTY_FORM, words: gap.words }, 1)
      .then(setReply)
      .catch((error: unknown) => setProblem(explain(error)))
      .finally(() => setIsBusy(false))
  }

  const best = reply?.papers[0]
  return (
    <div role="status">
      {!reply && (
        <button type="button" className="link" disabled={isBusy} onClick={look}>
          {isBusy ? 'Looking…' : 'Has someone else done this? Look in all of OpenAlex'}
        </button>
      )}
      {reply && !best && (
        <p>
          OpenAlex has no paper with all the words “{gap.words}”. Someone may still have written about
          it in other words.
        </p>
      )}
      {best && (
        <p>
          OpenAlex has {reply.total.toLocaleString('en')}{' '}
          {reply.total === 1 ? 'paper' : 'papers'} with the words “{gap.words}”. Read this one
          first: <a href={`#paper/${best.id}`}>{best.title}</a>
          {best.year && ` (${best.year})`}.
        </p>
      )}
      {problem && <p className="problem">{problem}</p>}
    </div>
  )
}

type OpenQuestion = { paper: Paper; next: Answer; limits: Answer; isAbstract: boolean }

/** What the authors themselves call missing. This is stronger than anything that we count. */
function OpenQuestions({ paperIds }: { paperIds: number[] }) {
  const [found, setFound] = useState<OpenQuestion[] | null>(null)
  // The list itself is new after every drawing, although its numbers are the same.
  const ids = paperIds.join()

  useEffect(() => {
    let isOpen = true
    // A paper that was removed has no profile any more, so we leave it out.
    void Promise.all(
      ids.split(',').map((id) => getProfile(Number(id)).catch(() => null)),
    ).then((replies) => {
      if (!isOpen) return
      setFound(
        replies.flatMap((reply) =>
          reply?.profile
            ? {
                paper: reply.paper,
                next: reply.profile.answers.future_work,
                limits: reply.profile.answers.limitations,
                isAbstract: reply.profile.source.kind === 'abstract',
              }
            : [],
        ),
      )
    })
    return () => {
      isOpen = false
    }
  }, [ids])

  return (
    <>
      <h3 className="section-title">What the authors say is still missing</h3>
      {!found && <p role="status">Loading…</p>}
      {found?.length === 0 && <p>These papers have no profile any more.</p>}
      {found?.map(({ paper, next, limits, isAbstract }) => (
        <article key={paper.id} className="gap">
          <div>
            <h4>
              <a href={`#paper/${paper.id}`}>{paper.title}</a>
            </h4>
            <p className="facts">{paper.year}</p>
          </div>
          <div>
            <h5>To study next</h5>
            <AnswerText answer={next} paper={paper} isAbstract={isAbstract} />
            <h5>Limits of this study</h5>
            <AnswerText answer={limits} paper={paper} isAbstract={isAbstract} />
          </div>
        </article>
      ))}
    </>
  )
}
