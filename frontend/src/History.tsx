import { useEffect, useState } from 'react'
import { deleteComparison, listComparisons, Problem, type Comparison } from './api.ts'
import { focusNextTo } from './focusNextTo.ts'

/** The Compare page shows this many. The others are on the page with the full history. */
const NEWEST = 5

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

const madeAt = ({ made_at }: Comparison) => Date.parse(made_at)
const titleOf = ({ result }: Comparison) => result.papers[0].title
const newestFirst = (a: Comparison, b: Comparison) => madeAt(b) - madeAt(a)

const ORDERS = {
  newest: { name: 'Newest', compare: newestFirst },
  oldest: { name: 'Oldest', compare: (a, b) => madeAt(a) - madeAt(b) },
  most: {
    name: 'Most papers',
    compare: (a, b) => b.result.papers.length - a.result.papers.length || newestFirst(a, b),
  },
  title: { name: 'Title', compare: (a, b) => titleOf(a).localeCompare(titleOf(b)) },
} satisfies Record<string, { name: string; compare: (a: Comparison, b: Comparison) => number }>
type Order = keyof typeof ORDERS

/** The newest comparisons, on the Compare page. */
export function History() {
  const { comparisons, problem, remove } = useHistory()
  if (!comparisons?.length && !problem) return null
  return (
    <section aria-labelledby="earlier">
      <h2 id="earlier" className="handwritten">
        History
      </h2>
      <p className="facts">See your earlier comparisons</p>
      <HistoryProblem problem={problem} />
      <Cards
        comparisons={(comparisons ?? []).toSorted(newestFirst).slice(0, NEWEST)}
        onRemove={remove}
      />
      {comparisons && comparisons.length > NEWEST && (
        <p>
          <a href="#history">See the full history</a>
        </p>
      )}
    </section>
  )
}

/** Every comparison, on a page of its own. */
export function HistoryPage() {
  const { comparisons, problem, remove } = useHistory()
  const [order, setOrder] = useState<Order>('newest')
  return (
    <>
      <p>
        <a href="#compare">Back to Compare</a>
      </p>
      <h2 className="page-title handwritten">History</h2>
      <HistoryProblem problem={problem} />
      {!comparisons && !problem && <p role="status">Loading…</p>}
      {comparisons?.length === 0 && <p>No comparisons yet.</p>}
      {comparisons && comparisons.length > 1 && (
        <div className="filters">
          <label>
            Sort by
            <select value={order} onChange={(event) => setOrder(event.target.value as Order)}>
              {Object.entries(ORDERS).map(([value, { name }]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <Cards
        comparisons={(comparisons ?? []).toSorted(ORDERS[order].compare)}
        onRemove={remove}
      />
    </>
  )
}

function useHistory() {
  // null means that we do not know yet.
  const [comparisons, setComparisons] = useState<Comparison[] | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    listComparisons()
      .then((found) => isOpen && setComparisons(found))
      .catch((error: unknown) => isOpen && setProblem(explain(error)))
    return () => {
      isOpen = false
    }
  }, [])

  function remove(id: number, card: Element | null) {
    if (!window.confirm('Delete this comparison? The papers and their profiles stay.')) return
    setProblem('')
    deleteComparison(id)
      .then(() => {
        focusNextTo(card, 'a')
        setComparisons((all) => all?.filter((one) => one.id !== id) ?? null)
      })
      .catch((error: unknown) => setProblem(explain(error)))
  }

  return { comparisons, problem, remove }
}

type CardsProps = {
  comparisons: Comparison[]
  onRemove: (id: number, card: Element | null) => void
}

function Cards({ comparisons, onRemove }: CardsProps) {
  if (comparisons.length === 0) return null
  return (
    <ul className="history">
      {comparisons.map((comparison) => {
        const others = comparison.result.papers.length - 1
        const name = `${titleOf(comparison)} and ${others} other ${others === 1 ? 'paper' : 'papers'}`
        return (
          <li key={comparison.id}>
            <a href={`#comparison/${comparison.id}`}>{name}</a>
            <p className="row facts">
              <span>
                {new Date(comparison.made_at).toLocaleDateString('en', { dateStyle: 'medium' })}
              </span>
              <button
                type="button"
                className="link"
                aria-label={`Delete: ${name}`}
                onClick={(event) => onRemove(comparison.id, event.currentTarget.closest('li'))}
              >
                Delete
              </button>
            </p>
          </li>
        )
      })}
    </ul>
  )
}

function HistoryProblem({ problem }: { problem: string }) {
  if (!problem) return null
  return (
    <p className="problem" role="alert">
      {problem}
    </p>
  )
}
