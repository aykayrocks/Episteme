import { MOST_PAPERS } from './comparisonList.ts'
import { useLibrary } from './library.ts'

/** Stays at the bottom of the window while papers are ticked, and leads to the next step. */
export function PickedPapers() {
  const number = useLibrary().listed?.length ?? 0
  if (number === 0) return null
  return (
    <aside className="picked" aria-label="Papers to compare">
      <div>
        <strong>
          {number} {number === 1 ? 'paper' : 'papers'} picked
        </strong>
        {number === 1 ? (
          <span className="facts">Pick at least one more.</span>
        ) : (
          <span className="facts wide-only">You can pick up to {MOST_PAPERS}.</span>
        )}
      </div>
      <a className="button primary" href="#compare">
        {number === 1 ? (
          'See your list'
        ) : (
          <>
            Compare<span className="wide-only"> these papers</span>
          </>
        )}
      </a>
    </aside>
  )
}
