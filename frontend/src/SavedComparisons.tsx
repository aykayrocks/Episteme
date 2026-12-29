import { useRef } from 'react'
import { forgetComparison, type SavedComparison } from './api.ts'
import { dayOf } from './dates.ts'
import { focusNextTo } from './focusNextTo.ts'
import { useLibrary } from './library.ts'
import { RenameComparison } from './SaveComparison.tsx'
import { useWork } from './useWork.ts'

const TITLES = 2
const LONGEST = 60

/** The first papers of a comparison, and how many more there are. */
function namePapers(titles: string[]): string {
  const first = titles
    .slice(0, TITLES)
    .map((title) => (title.length > LONGEST ? `${title.slice(0, LONGEST).trimEnd()}…` : title))
  const others = titles.length - TITLES
  return `${titles.length} papers: ${first.join('; ')}${others > 0 ? `; and ${others} more` : ''}`
}

/** The comparisons that the user saved, each under its own name. */
export function SavedComparisons() {
  const { savedComparisons } = useLibrary()
  const { run, message } = useWork()
  const list = useRef<HTMLUListElement>(null)

  async function remove({ id, name }: SavedComparison, index: number) {
    if (!window.confirm(`Remove “${name}” from here? It stays in your History.`)) return
    const card = list.current?.children[index]
    await run(async () => {
      await forgetComparison(id)
      focusNextTo(card, 'a')
    })
  }

  return (
    <div>
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
      {savedComparisons.length === 0 && (
        <p>
          You have not saved a comparison yet. Open one in <a href="#compare">Compare</a>, then press
          “Save this comparison”.
        </p>
      )}
      {savedComparisons.length > 0 && (
        <ul ref={list} className="history">
          {savedComparisons.map((one, index) => (
            <li key={one.id}>
              <a href={`#comparison/${one.id}`}>{one.name}</a>
              <p className="facts">{namePapers(one.titles)}</p>
              <p className="row facts">
                <span>Saved {dayOf(one.saved_at)}</span>
                <RenameComparison id={one.id} name={one.name} />
                <button
                  type="button"
                  className="link"
                  aria-label={`Remove: ${one.name}`}
                  onClick={() => void remove(one, index)}
                >
                  Remove
                </button>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
