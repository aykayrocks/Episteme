import { useState, type FormEvent } from 'react'
import {
  addToCollection,
  addToComparison,
  createCollection,
  Problem,
  removePaper,
  savePaper,
  takeFromCollection,
  takeOffComparison,
  type Paper,
} from './api.ts'
import { canTakeOff } from './comparisonList.ts'
import { useLibrary } from './library.ts'

type Props = { paper: Paper; onRemoved?: () => void }

/** The buttons under a paper: save it, remove it, and choose its collections. */
export function PaperActions({ paper, onRemoved }: Props) {
  const { collections, reload } = useLibrary()
  const [isChoosing, setIsChoosing] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [newName, setNewName] = useState('')

  async function run(work: () => Promise<unknown>) {
    setIsBusy(true)
    setMessage('')
    try {
      await work()
    } catch (error) {
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
    }
    await reload()
    setIsBusy(false)
  }

  function remove() {
    const losses = [
      paper.collection_ids.length > 0 && 'It will leave its collections.',
      paper.is_listed && 'It stays on your comparison list.',
      paper.is_listed
        ? (paper.note || paper.saved_method) &&
          'Your note and its saved methodology will be deleted.'
        : (paper.note || paper.has_profile || paper.saved_method) &&
          'Your note, its profile and its saved methodology will be deleted.',
      paper.has_profile && 'Comparisons you made with it stay, with their quotes from it.',
      paper.full_text === 'yours' &&
        !paper.is_listed &&
        'Episteme will delete its copy of the PDF. Your own file is not touched.',
    ].filter(Boolean)
    const question = ['Remove this paper from My papers?', ...losses].join(' ')
    if (losses.length > 0 && !window.confirm(question)) return
    void run(async () => {
      await removePaper(paper.id)
      onRemoved?.()
    })
  }

  function compare() {
    if (!paper.is_listed) void run(() => addToComparison(paper.id))
    else if (canTakeOff([paper])) void run(() => takeOffComparison(paper.id))
  }

  function addNew(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      const collection = await createCollection(newName)
      setNewName('')
      await addToCollection(collection.id, paper.id)
    })
  }

  const names = collections
    .filter((collection) => paper.collection_ids.includes(collection.id))
    .map((collection) => collection.name)

  return (
    <div className="actions">
      <div className="row">
        {paper.is_saved ? (
          <button type="button" className="small" disabled={isBusy} onClick={remove}>
            Remove
          </button>
        ) : (
          <button
            type="button"
            className="small"
            disabled={isBusy}
            onClick={() => void run(() => savePaper(paper.id))}
          >
            Save
          </button>
        )}
        {/* A paper can be compared without being saved. */}
        <button
          type="button"
          className="small"
          aria-pressed={paper.is_listed}
          disabled={isBusy}
          onClick={compare}
        >
          Compare
        </button>
        <button
          type="button"
          className="small"
          aria-expanded={isChoosing}
          onClick={() => setIsChoosing(!isChoosing)}
        >
          Collections
        </button>
        {paper.is_saved && (
          <span className="facts">Saved{names.length > 0 && ` in ${names.join(', ')}`}</span>
        )}
        {paper.is_listed && (
          <span className="facts">
            On your <a href="#compare">comparison list</a>
          </span>
        )}
      </div>

      {isChoosing && (
        <div className="choices">
          {collections.map((collection) => {
            const isIn = paper.collection_ids.includes(collection.id)
            const change = isIn ? takeFromCollection : addToCollection
            return (
              <label key={collection.id}>
                <input
                  type="checkbox"
                  checked={isIn}
                  disabled={isBusy}
                  onChange={() => void run(() => change(collection.id, paper.id))}
                />
                {collection.name}
              </label>
            )
          })}
          <form className="row" onSubmit={addNew}>
            <input
              type="text"
              aria-label="Name of a new collection"
              placeholder="New collection, such as Thesis"
              maxLength={100}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
            <button type="submit" className="small" disabled={isBusy || !newName.trim()}>
              Add
            </button>
          </form>
        </div>
      )}
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </div>
  )
}
