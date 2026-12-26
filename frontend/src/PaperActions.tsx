import { useState } from 'react'
import {
  addToCollection,
  addToComparison,
  createCollection,
  Problem,
  removePaper,
  savePaper,
  setReading,
  setTags,
  takeFromCollection,
  takeOffComparison,
  type Paper,
} from './api.ts'
import { Choices } from './Choices.tsx'
import { Citations } from './Citations.tsx'
import { canTakeOff } from './comparisonList.ts'
import { listTags, useLibrary } from './library.ts'
import { ReadingProgress } from './ReadingProgress.tsx'
import { useKeepFocus } from './useKeepFocus.ts'

type Props = {
  paper: Paper
  titleId: string
  /** In a list, a box in front of the paper does this instead. */
  canCompare?: boolean
  onRemoved?: () => void
}

/** The buttons under a paper: save it, remove it, organise it and cite it. */
export function PaperActions({ paper, titleId, canCompare, onRemoved }: Props) {
  const { papers, collections, reload } = useLibrary()
  const [open, setOpen] = useState<'collections' | 'tags' | 'citation' | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [message, setMessage] = useState('')
  useKeepFocus(isBusy)

  /** Do some work, then show its result everywhere. Resolves to true if it worked. */
  async function run(work: () => Promise<unknown>): Promise<boolean> {
    let worked = true
    setIsBusy(true)
    setMessage('')
    try {
      await work()
    } catch (error) {
      worked = false
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
    }
    await reload()
    setIsBusy(false)
    return worked
  }

  const toggle = (part: typeof open) => setOpen(open === part ? null : part)

  function remove() {
    const losses = [
      paper.collection_ids.length > 0 && 'It will leave its collections.',
      paper.is_listed && 'It stays on your comparison list.',
      paper.is_listed
        ? (paper.note || paper.saved_method) &&
          'Your note and its saved methodology will be deleted.'
        : (paper.note || paper.has_profile || paper.saved_method) &&
          'Your note, its profile and its saved methodology will be deleted.',
      (paper.tags.length > 0 || paper.reading_status) &&
        'Its tags and your reading progress will be deleted.',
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

  const names = collections
    .filter((collection) => paper.collection_ids.includes(collection.id))
    .map((collection) => collection.name)

  return (
    <div className="actions">
      <div className="row">
        {paper.is_saved ? (
          <button type="button" className="small"
 aria-describedby={titleId} disabled={isBusy} onClick={remove}>
            Remove
          </button>
        ) : (
          <button
            type="button"
            className="small"
            aria-describedby={titleId}
            disabled={isBusy}
            onClick={() => void run(() => savePaper(paper.id))}
          >
            Save
          </button>
        )}
        {/* A paper can be compared without being saved. */}
        {canCompare && (
          <button
            type="button"
            className="small"
            aria-describedby={titleId}
            aria-pressed={paper.is_listed}
            disabled={isBusy}
            onClick={compare}
          >
            Compare
          </button>
        )}
        <button
          type="button"
          className="small"
          aria-describedby={titleId}
          aria-expanded={open === 'collections'}
          onClick={() => toggle('collections')}
        >
          Collections
        </button>
        {paper.is_saved && (
          <button
            type="button"
            className="small"
            aria-describedby={titleId}
            aria-expanded={open === 'tags'}
            onClick={() => toggle('tags')}
          >
            Tags
          </button>
        )}
        <button
          type="button"
          className="small"
          aria-describedby={titleId}
          aria-expanded={open === 'citation'}
          onClick={() => toggle('citation')}
        >
          Cite
        </button>
        {/* Always on the page, because a screen reader only speaks up when its text changes. */}
        <span role="status" className="row">
          {paper.is_saved && (
            <span className="facts">Saved{names.length > 0 && ` in ${names.join(', ')}`}</span>
          )}
          {paper.is_listed && (
            <span className="facts">
              On your <a href="#compare">comparison list</a>
            </span>
          )}
        </span>
      </div>

      {paper.is_saved && (
        <ReadingProgress
          paper={paper}
          isBusy={isBusy}
          onChange={(status, page) => void run(() => setReading(paper.id, status, page))}
        />
      )}

      {open === 'collections' && (
        <Choices
          choices={collections.map(({ id, name }) => {
            const isChosen = paper.collection_ids.includes(id)
            const change = isChosen ? takeFromCollection : addToCollection
            return { name, isChosen, toggle: () => void run(() => change(id, paper.id)) }
          })}
          isBusy={isBusy}
          label="Name of a new collection"
          example="New collection, such as Thesis"
          longest={100}
          onAdd={(name) =>
            run(async () => {
              const collection = await createCollection(name)
              await addToCollection(collection.id, paper.id)
            })
          }
        />
      )}
      {open === 'tags' && (
        <Choices
          choices={listTags(papers).map((name) => {
            const isChosen = paper.tags.includes(name)
            const tags = isChosen
              ? paper.tags.filter((tag) => tag !== name)
              : [...paper.tags, name]
            return { name, isChosen, toggle: () => void run(() => setTags(paper.id, tags)) }
          })}
          isBusy={isBusy}
          label="Name of a new tag"
          example="New tag, such as sleep"
          longest={50}
          onAdd={(name) => run(() => setTags(paper.id, [...paper.tags, name]))}
        />
      )}
      {open === 'citation' && <Citations paperIds={[paper.id]} />}
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </div>
  )
}
