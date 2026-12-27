import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { createCollection, Problem } from './api.ts'
import { useLibrary } from './library.ts'
import { choose, useChoices, type View } from './libraryChoices.ts'
import { belongs, findView, LISTS } from './libraryViews.ts'

/** The lists of My papers, for the sidebar. `onChosen` lets a phone close the sidebar. */
export function Shelves({ onChosen }: { onChosen?: () => void }) {
  const { papers, collections, problem } = useLibrary()
  const view = findView(useChoices().view, collections)
  if (!papers || problem) return null

  const shelf = (one: View, name: string) => (
    <li key={one}>
      <button
        type="button"
        aria-pressed={one === view}
        onClick={() => {
          choose({ view: one })
          onChosen?.()
        }}
      >
        {name} {one !== 'gaps' && <span>{papers.filter((paper) => belongs(paper, one)).length}</span>}
      </button>
    </li>
  )

  return (
    <div className="shelves">
      <ul aria-label="Lists in My papers">
        {LISTS.map((one) => shelf(one.view, one.name))}
        {shelf('gaps', 'Saved gaps')}
      </ul>
      <h2 id="collections">Your collections</h2>
      {collections.length > 0 && (
        <ul aria-labelledby="collections">{collections.map((one) => shelf(one.id, one.name))}</ul>
      )}
      <NewCollection />
    </div>
  )
}

function NewCollection() {
  const { reload } = useLibrary()
  const [isOpen, setIsOpen] = useState(false)
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)

  function close() {
    setIsOpen(false)
    setName('')
    setMessage('')
    opener.current?.focus()
  }

  async function create(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setMessage('Type a name first.')
      return
    }
    setIsBusy(true)
    setMessage('')
    try {
      await createCollection(name.trim())
      await reload()
      close()
    } catch (error) {
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
    } finally {
      setIsBusy(false)
    }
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
        + New collection
      </button>
      {isOpen && (
        <form onSubmit={(event) => void create(event)} onKeyDown={press}>
          <label htmlFor="new-collection">Name of the collection</label>
          <input
            id="new-collection"
            type="text"
            autoFocus
            autoComplete="off"
            maxLength={100}
            placeholder="Such as Thesis"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="primary" disabled={isBusy}>
            Create
          </button>
          {message && (
            <p className="problem" role="alert">
              {message}
            </p>
          )}
        </form>
      )}
    </>
  )
}
