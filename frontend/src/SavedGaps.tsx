import { useEffect, useState } from 'react'
import {
  forgetGap,
  listComparisons,
  listGaps,
  Problem,
  type Comparison,
  type SavedGap,
} from './api.ts'
import { DownloadButton } from './DownloadButton.tsx'
import { focusNextTo } from './focusNextTo.ts'
import { Proof } from './Proof.tsx'

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

/** The possible gaps that the user saved for later, with their quotes. */
export function SavedGaps() {
  const [gaps, setGaps] = useState<SavedGap[] | null>(null)
  const [comparisons, setComparisons] = useState<Comparison[]>([])
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    listGaps()
      .then((all) => isOpen && setGaps(all))
      .catch((error: unknown) => isOpen && setProblem(explain(error)))
    // They only say which papers a gap is about. The gaps make sense without them.
    listComparisons()
      .then((all) => isOpen && setComparisons(all))
      .catch(() => undefined)
    return () => {
      isOpen = false
    }
  }, [])

  function remove(gap: SavedGap, card: Element | null) {
    if (!window.confirm(`Remove “${gap.title}” from your saved gaps?`)) return
    setProblem('')
    forgetGap(gap.id)
      .then(() => {
        focusNextTo(card, 'button')
        setGaps((all) => all?.filter((one) => one !== gap) ?? null)
      })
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
      {gaps && gaps.length > 0 && (
        <DownloadButton
          title="Saved gaps"
          describe={async () =>
            (await import('./download/gapsFile.ts')).describeGaps(gaps, comparisons)
          }
        />
      )}
      {gaps?.map((gap) => (
        <article key={gap.id} className="gap">
          {gap.kind === 'authors' ? <AuthorsSay gap={gap} /> : <NobodyDid gap={gap} />}
          <details>
            <summary>See the quotes</summary>
            <Proof proof={gap.proof} />
          </details>
          {gap.kind === 'papers' && (
            <WhichPapers comparison={comparisons.find((one) => one.id === gap.comparison_id)} />
          )}
          <div className="row">
            <button
              type="button"
              className="link"
              aria-label={`Remove: ${gap.title}`}
              onClick={(event) => remove(gap, event.currentTarget.closest('article'))}
            >
              Remove
            </button>
          </div>
        </article>
      ))}
    </div>
  )
}

function NobodyDid({ gap }: { gap: SavedGap }) {
  return (
    <>
      <h3>{gap.title}</h3>
      {/* A gap from before the titles were sentences needs this to make sense. */}
      {!gap.title.endsWith('.') && <p>{gap.why}</p>}
      <p>
        <strong>You could ask:</strong> {gap.question}
      </p>
    </>
  )
}

function AuthorsSay({ gap }: { gap: SavedGap }) {
  return (
    <>
      <h3>
        <a href={`#paper/${gap.proof[0].paper_id}`}>{gap.title}</a>
      </h3>
      <div className="gap-parts">
        <div>
          <h4>To study next</h4>
          {gap.question ? <p>{gap.question}</p> : <p className="facts">Not stated.</p>}
        </div>
        <div>
          <h4>What this study left out</h4>
          {gap.why ? <p>{gap.why}</p> : <p className="facts">Not stated.</p>}
        </div>
      </div>
    </>
  )
}

/** "None of the 3 papers" says little in a list from many comparisons. */
function WhichPapers({ comparison }: { comparison: Comparison | undefined }) {
  if (!comparison) return null
  const { papers } = comparison.result
  return (
    <details>
      <summary>Which {papers.length} papers?</summary>
      <ol>
        {papers.map((paper) => (
          <li key={paper.id}>
            <a href={`#paper/${paper.id}`}>{paper.title}</a>
          </li>
        ))}
      </ol>
    </details>
  )
}
