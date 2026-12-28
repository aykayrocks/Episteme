import { useEffect, useState, type ReactNode } from 'react'
import { AnswerText } from './AnswerText.tsx'
import {
  forgetGap,
  getProfile,
  listComparisons,
  listGaps,
  Problem,
  saveGap,
  searchPapers,
  type Answer,
  type Comparison,
  type Gap,
  type Paper,
  type SavedGap,
  type SearchReply,
} from './api.ts'
import { dayOf, nameOf } from './comparisonName.ts'
import { findGaps, noneOf, type FoundGap } from './findGaps.ts'
import { Proof } from './Proof.tsx'
import { EMPTY_FORM } from './searchForm.ts'

// More would push the end of the page out of sight. The others open with a click.
const AT_FIRST = 3

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

/** The two places to look for a gap. They are two pages, so that each has its own address. */
export function GapTabs({ page }: { page: 'mine' | 'field' }) {
  return (
    <div className="page-head">
      <h2 className="page-title handwritten">Research Gaps</h2>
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
  // null means that we do not know yet.
  const [comparisons, setComparisons] = useState<Comparison[] | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    listComparisons()
      .then((all) => isOpen && setComparisons(all))
      .catch((error: unknown) => isOpen && setProblem(explain(error)))
    return () => {
      isOpen = false
    }
  }, [])

  if (problem) return <p className="problem">{problem}</p>
  if (!comparisons) return <p role="status">Loading…</p>
  if (comparisons.length === 0) {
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

  // The backend sends the newest first.
  const comparison = id === null ? comparisons[0] : comparisons.find((one) => one.id === id)
  return (
    <div className="gaps">
      <p>After you have compared papers, you can analyze the research gaps they leave.</p>
      <div className="gaps-from">
        <label htmlFor="gaps-from">Gaps from this comparison</label>
        <select
          id="gaps-from"
          value={comparison?.id ?? ''}
          // Not a new page in the history, so Back does not go through every choice.
          onChange={(event) => window.location.replace(`#gaps/${event.target.value}`)}
        >
          {!comparison && <option value="">Choose one</option>}
          {comparisons.map((one) => (
            <option key={one.id} value={one.id}>
              {dayOf(one)}: {nameOf(one)}
            </option>
          ))}
        </select>
        {comparison && (
          <p>
            <a href={`#comparison/${comparison.id}`}>Open this comparison</a>
          </p>
        )}
      </div>
      {comparison ? (
        <Gaps key={comparison.id} comparison={comparison} />
      ) : (
        <p className="problem">This comparison no longer exists.</p>
      )}
    </div>
  )
}

function Gaps({ comparison }: { comparison: Comparison }) {
  const { papers } = comparison.result
  const { problem, isSaved, toggle } = useSavedGaps()
  const withPdf = new Set(papers.filter((paper) => paper.has_pdf).map((paper) => paper.id))
  const gaps = findGaps(comparison)
  const abstracts = papers.filter((paper) => paper.source === 'abstract').length

  const showGap = (gap: FoundGap) => (
    <article key={gap.title} className="gap">
      <h3>{gap.title}</h3>
      <p>
        <strong>You could ask:</strong> {gap.question}
      </p>
      <details>
        <summary>See the quotes</summary>
        <Proof proof={gap.proof} withPdf={withPdf} />
      </details>
      <LookOutside words={gap.words}>
        <SaveButton title={gap.title} isSaved={isSaved(gap)} onClick={() => toggle(gap)} />
      </LookOutside>
    </article>
  )

  return (
    <>
      {abstracts > 0 && (
        <p className="facts">
          Episteme read only the abstract of {abstracts} of these papers. The full papers may say
          more, so check them first.
        </p>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      <section aria-labelledby="authors-want">
        <h2 id="authors-want">What the authors want studied next</h2>
        <OpenQuestions comparison={comparison} isSaved={isSaved} onToggle={toggle} />
      </section>

      <section aria-labelledby="nobody-did">
        <h2 id="nobody-did">
          What {noneOf(papers.length)[0].toLowerCase() + noneOf(papers.length).slice(1)} did
        </h2>
        {gaps.length === 0 ? (
          <p>
            Nothing stands out. These papers have too little in common, or too much is unclear in
            them. Add more papers on the same topic and compare again.
          </p>
        ) : (
          <p className="facts">
            Among the papers analysed, Episteme found none of these. A paper may still mention one.
          </p>
        )}
        {gaps.slice(0, AT_FIRST).map(showGap)}
        {gaps.length > AT_FIRST && (
          <details className="more-gaps">
            <summary>Show {gaps.length - AT_FIRST} more</summary>
            {gaps.slice(AT_FIRST).map(showGap)}
          </details>
        )}
      </section>
    </>
  )
}

/** Which gaps are in My papers. A gap is the same one if its title and its comparison are. */
function useSavedGaps() {
  const [saved, setSaved] = useState<SavedGap[]>([])
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    listGaps()
      .then((all) => isOpen && setSaved(all))
      .catch((error: unknown) => isOpen && setProblem(explain(error)))
    return () => {
      isOpen = false
    }
  }, [])

  const find = ({ title, comparison_id }: Gap) =>
    saved.find((one) => one.title === title && one.comparison_id === comparison_id)

  function toggle(gap: Gap) {
    const old = find(gap)
    const { title, why, question, comparison_id, kind, proof } = gap
    setProblem('')
    const work = old
      ? forgetGap(old.id).then(() => setSaved((all) => all.filter((one) => one.id !== old.id)))
      : saveGap({ title, why, question, comparison_id, kind, proof }).then((one) =>
          setSaved((all) => [one, ...all]),
        )
    work.catch((error: unknown) => setProblem(explain(error)))
  }

  return { problem, toggle, isSaved: (gap: Gap) => find(gap) !== undefined }
}

type SaveProps = { title: string; isSaved: boolean; onClick: () => void }

function SaveButton({ title, isSaved, onClick }: SaveProps) {
  return (
    <button
      type="button"
      className="save"
      aria-pressed={isSaved}
      aria-label={`Save for later: ${title}`}
      onClick={onClick}
    >
      {isSaved ? 'Saved' : 'Save for later'}
    </button>
  )
}

/** Searches all of OpenAlex for a gap, only when the user asks, because searches are limited. */
function LookOutside({ words, children }: { words: string | null; children: ReactNode }) {
  const [reply, setReply] = useState<SearchReply | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState('')

  function look() {
    if (!words) return
    setIsBusy(true)
    setProblem('')
    searchPapers({ ...EMPTY_FORM, words }, 1)
      .then(setReply)
      .catch((error: unknown) => setProblem(explain(error)))
      .finally(() => setIsBusy(false))
  }

  const best = reply?.papers[0]
  return (
    <>
      <div className="row">
        {children}
        {words && !reply && (
          <button type="button" className="link" disabled={isBusy} onClick={look}>
            {isBusy ? 'Looking…' : `Search all papers for “${words}”`}
          </button>
        )}
      </div>
      <div role="status">
        {reply && !best && (
          <p>
            OpenAlex has no paper with all the words “{words}”. Someone may still have written about
            it in other words.
          </p>
        )}
        {best && (
          <p>
            OpenAlex has {reply.total.toLocaleString('en')}{' '}
            {reply.total === 1 ? 'paper' : 'papers'} with the words “{words}”. Read this one first:{' '}
            <a href={`#paper/${best.id}`}>{best.title}</a>
            {best.year && ` (${best.year})`}.
          </p>
        )}
        {problem && <p className="problem">{problem}</p>}
      </div>
    </>
  )
}

type OpenQuestion = { paper: Paper; next: Answer; limits: Answer; isAbstract: boolean }
type OpenQuestionsProps = {
  comparison: Comparison
  isSaved: (gap: Gap) => boolean
  onToggle: (gap: Gap) => void
}

/** What the authors themselves call missing. This is stronger than anything that we count. */
function OpenQuestions({ comparison, isSaved, onToggle }: OpenQuestionsProps) {
  const [found, setFound] = useState<OpenQuestion[] | null>(null)
  const { papers, topics } = comparison.result
  // The list itself is new after every drawing, although its numbers are the same.
  const ids = papers.map((paper) => paper.id).join()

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

  if (!found) return <p role="status">Loading…</p>
  if (found.length === 0) return <p>These papers have no profile any more.</p>
  return found.map(({ paper, next, limits, isAbstract }) => {
    const places = topics.regions
      .filter((region) => region.mentions.some((mention) => mention.paper_id === paper.id))
      .map((region) => region.name)
    const gap = toGap(comparison.id, paper, next, limits)
    return (
      <article key={paper.id} className="gap">
        <h3>
          <a href={`#paper/${paper.id}`}>{paper.title}</a>
        </h3>
        <p className="facts">{[paper.year, places.join(', ')].filter(Boolean).join(' · ')}</p>
        <div className="gap-parts">
          <div>
            <h4>To study next</h4>
            <AnswerText answer={next} paper={paper} isAbstract={isAbstract} />
          </div>
          <div>
            <h4>What this study left out</h4>
            <AnswerText answer={limits} paper={paper} isAbstract={isAbstract} />
          </div>
        </div>
        {gap && (
          <div className="row">
            <SaveButton title={gap.title} isSaved={isSaved(gap)} onClick={() => onToggle(gap)} />
          </div>
        )}
      </article>
    )
  })
}

/** What to keep of one paper's open questions, or null if its authors name none. */
function toGap(comparisonId: number, paper: Paper, next: Answer, limits: Answer): Gap | null {
  const found = [next, limits].filter((answer) => answer.state === 'found')
  if (found.length === 0) return null
  const quotes = new Map(found.flatMap((one) => one.quotes).map((quote) => [quote.text, quote]))
  return {
    title: paper.title,
    question: next.state === 'found' ? next.text : '',
    why: limits.state === 'found' ? limits.text : '',
    comparison_id: comparisonId,
    kind: 'authors',
    proof: [{ paper_id: paper.id, title: paper.title, quotes: [...quotes.values()] }],
  }
}
