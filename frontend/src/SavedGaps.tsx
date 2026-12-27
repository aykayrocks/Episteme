import { useEffect, useState } from 'react'
import { forgetGap, listGaps, Problem, type SavedGap } from './api.ts'
import { Proof } from './Proof.tsx'

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

/** The possible gaps that the user saved for later, with their quotes. */
export function SavedGaps() {
  const [gaps, setGaps] = useState<SavedGap[] | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    listGaps()
      .then((all) => isOpen && setGaps(all))
      .catch((error: unknown) => isOpen && setProblem(explain(error)))
    return () => {
      isOpen = false
    }
  }, [])

  function remove(gap: SavedGap) {
    if (!window.confirm(`Remove “${gap.title}” from your saved gaps?`)) return
    setProblem('')
    forgetGap(gap.id)
      .then(() => setGaps((all) => all?.filter((one) => one !== gap) ?? null))
      .catch((error: unknown) => setProblem(explain(error)))
  }

  return (
    <div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {!gaps && !problem && <p role="status">Loading…</p>}
      {gaps?.length === 0 && (
        <p>
          You have not saved a gap yet. Compare some papers, then press “Save for later” under a gap in{' '}
          <a href="#gaps">Gaps</a>.
        </p>
      )}
      {gaps?.map((gap) => (
        <article key={gap.id} className="saved-gap">
          <h3>{gap.title}</h3>
          <p>{gap.why}</p>
          <p>
            <strong>A question to explore:</strong> {gap.question}
          </p>
          <details>
            <summary>
              Proof from {gap.proof.length} {gap.proof.length === 1 ? 'paper' : 'papers'}
            </summary>
            <Proof proof={gap.proof} />
          </details>
          <button
            type="button"
            className="link"
            aria-label={`Remove: ${gap.title}`}
            onClick={() => remove(gap)}
          >
            Remove
          </button>
        </article>
      ))}
    </div>
  )
}
