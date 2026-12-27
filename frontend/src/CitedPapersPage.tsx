import { useEffect, useState } from 'react'
import {
  addToComparison,
  getProfile,
  listReferences,
  Problem,
  takeOffComparison,
  type Paper,
} from './api.ts'
import { canTakeOff, describe, isReadable, MOST_PAPERS } from './comparisonList.ts'
import { useLibrary } from './library.ts'
import { useKeepFocus } from './useKeepFocus.ts'

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

/** A paper and the papers it cites, to put on the comparison list. */
export function CitedPapersPage({ paperId }: { paperId: number }) {
  const { listed, reload, withLatest } = useLibrary()
  const [found, setFound] = useState<Paper[] | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useKeepFocus(isBusy)

  useEffect(() => {
    let isOpen = true
    Promise.all([getProfile(paperId), listReferences(paperId)])
      .then(([{ paper }, cited]) => {
        if (isOpen) setFound([paper, ...cited.filter((one) => one.id !== paperId)])
      })
      .catch((error: unknown) => isOpen && setProblem(explain(error)))
    return () => {
      isOpen = false
    }
  }, [paperId])

  async function toggle(paper: Paper) {
    if (paper.is_listed && !canTakeOff([paper])) return
    setIsBusy(true)
    setProblem('')
    try {
      await (paper.is_listed ? takeOffComparison(paper.id) : addToComparison(paper.id))
    } catch (error) {
      setProblem(explain(error))
    }
    await reload()
    setIsBusy(false)
  }

  if (!found) return problem ? <p className="problem">{problem}</p> : <p role="status">Loading…</p>

  const papers = found.map(withLatest)
  const number = listed?.length ?? 0
  return (
    <>
      <h2 className="page-title">Compare a paper with the papers it cites</h2>
      <p>Tick the papers to put on your comparison list. This does not save them.</p>
      <p className="facts">
        The papers it cites come from OpenAlex, the most cited ones first, and the list can miss
        some. The first ones are often about general methods, so look further down for papers on the
        same topic.
      </p>
      {papers.length === 1 && <p>OpenAlex does not know which papers this one cites.</p>}
      <ul className="picks long">
        {papers.map((paper) => (
          <li key={paper.id}>
            <label>
              <input
                type="checkbox"
                checked={paper.is_listed}
                disabled={
                  isBusy || (!paper.is_listed && (!isReadable(paper) || number >= MOST_PAPERS))
                }
                onChange={() => void toggle(paper)}
              />
              <span>
                {paper.title}
                <span className="facts">
                  {paper.id === paperId && 'The paper you came from · '}
                  {describe(paper)}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <p>
        <a href="#compare">
          Go to your comparison list ({number} of at most {MOST_PAPERS})
        </a>
      </p>
    </>
  )
}
