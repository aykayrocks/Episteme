import { useRef, useState, type KeyboardEvent } from 'react'
import { DOWN, Icon } from './Icon.tsx'
import { useLibrary } from './library.ts'
import { choose, useChoices, type View } from './libraryChoices.ts'
import { belongs, findView, LISTS, OTHER_LISTS, READING_LISTS } from './libraryViews.ts'
import { NewListForm } from './NewListForm.tsx'

/** The lists of My papers, for the sidebar. `onChosen` lets a phone close the sidebar. */
export function Shelves({ onChosen }: { onChosen?: () => void }) {
  const { papers, collections, savedComparisons, problem } = useLibrary()
  const view = findView(useChoices().view, collections)
  const [isUnfolded, setIsUnfolded] = useState(READING_LISTS.some((one) => one.view === view))
  if (!papers || problem) return null

  const count = (one: View) =>
    one === 'comparisons'
      ? savedComparisons.length
      : papers.filter((paper) => belongs(paper, one)).length

  const button = (one: View, name: string) => (
    <button
      type="button"
      aria-pressed={one === view}
      onClick={() => {
        choose({ view: one })
        if (one === 'all') setIsUnfolded(true)
        onChosen?.()
      }}
    >
      {name} {one !== 'gaps' && <span>{count(one)}</span>}
    </button>
  )
  const shelf = (one: View, name: string) => <li key={one}>{button(one, name)}</li>

  return (
    <div className="shelves">
      <ul aria-label="Lists in My papers">
        <li className="with-fold">
          {button('all', 'All papers')}
          <button
            type="button"
            className="fold"
            aria-label="Show what you are reading"
            aria-expanded={isUnfolded}
            onClick={() => setIsUnfolded(!isUnfolded)}
          >
            <Icon shape={DOWN} />
          </button>
          {isUnfolded && (
            <ul aria-label="All papers, by reading progress">
              {READING_LISTS.map((one) => shelf(one.view, one.name))}
            </ul>
          )}
        </li>
        {LISTS.map((one) => shelf(one.view, one.name))}
        {OTHER_LISTS.map((one) => shelf(one.view, one.name))}
      </ul>
      <h2 id="lists">Your lists</h2>
      {collections.length > 0 && (
        <ul aria-labelledby="lists">{collections.map((one) => shelf(one.id, one.name))}</ul>
      )}
      <NewList onChosen={onChosen} />
    </div>
  )
}

function NewList({ onChosen }: { onChosen?: () => void }) {
  const { reload } = useLibrary()
  const [isOpen, setIsOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)

  function close() {
    setIsOpen(false)
    opener.current?.focus()
  }

  function press(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    // On a phone, Escape would also close the whole sidebar.
    event.stopPropagation()
    close()
  }

  return (
    <>
      <button
        ref={opener}
        type="button"
        className="small"
        aria-expanded={isOpen}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
      >
        + Create list
      </button>
      {isOpen && (
        <div onKeyDown={press}>
          <NewListForm
            onMade={async (list) => {
              await reload()
              close()
              choose({ view: list.id })
              onChosen?.()
            }}
          />
        </div>
      )}
    </>
  )
}
