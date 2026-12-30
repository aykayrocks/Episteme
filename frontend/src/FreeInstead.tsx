import { useEffect, useRef, useState, type RefObject } from 'react'
import { listSimilar, Problem, type Paper } from './api.ts'
import { listAuthors } from './authors.ts'
import { freeFromSearch } from './lastResults.ts'
import { useKeepFocus } from './useKeepFocus.ts'

const MOST_SIMILAR = 3

/** On a paper that Episteme cannot get in full: free papers to read instead. */
export function FreeInstead({ paper }: { paper: Paper }) {
  const [near] = useState(() => freeFromSearch(paper))
  // null until the user asks, because it takes one of their searches.
  const [similar, setSimilar] = useState<Paper[] | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const answer = useRef<HTMLElement>(null)
  useKeepFocus(isBusy)

  // The button that was pressed is gone, so someone with a keyboard goes on at the answer.
  useEffect(() => {
    if (similar && document.activeElement === document.body) answer.current?.focus()
  }, [similar])

  function find() {
    setIsBusy(true)
    setProblem('')
    listSimilar(paper.id)
      .then((found) => {
        const shown = new Set(near.map((one) => one.id))
        setSimilar(found.filter((one) => !shown.has(one.id)).slice(0, MOST_SIMILAR))
      })
      .catch((error: unknown) =>
        setProblem(error instanceof Problem ? error.message : 'Something went wrong.'),
      )
      .finally(() => setIsBusy(false))
  }

  return (
    <section className="panel instead" aria-labelledby="instead">
      <h2 id="instead">
        {near.length > 0 ? 'You can read these in full instead' : 'Read a similar paper in full'}
      </h2>
      <p>
        Episteme cannot get this paper in full
        {near.length > 0 ? ', but these papers from your search are free.' : '.'}
      </p>
      <PaperNames papers={near} />
      {!similar && (
        <p className="row">
          <button type="button" disabled={isBusy} onClick={find}>
            Find similar free papers
          </button>
          <span className="facts">Uses one search</span>
        </p>
      )}
      <div role="status">
        {isBusy && <p>Searching…</p>}
        {similar?.length === 0 && (
          <p ref={answer as RefObject<HTMLParagraphElement>} tabIndex={-1}>
            Episteme found no other free papers like this one.
          </p>
        )}
        {similar && similar.length > 0 && (
          <>
            <h3 ref={answer as RefObject<HTMLHeadingElement>} tabIndex={-1}>
              Closest in meaning to this paper
            </h3>
            <PaperNames papers={similar} />
          </>
        )}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  )
}

function PaperNames({ papers }: { papers: Paper[] }) {
  if (papers.length === 0) return null
  return (
    <ul>
      {papers.map((one) => (
        <li key={one.id}>
          <a href={`#paper/${one.id}`}>{one.title}</a>
          <span className="facts">
            {[listAuthors(one.authors), one.year].filter(Boolean).join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  )
}
