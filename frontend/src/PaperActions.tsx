import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import {
  addToCollection,
  addToComparison,
  createCollection,
  removePaper,
  savePaper,
  setReading,
  takeFromCollection,
  takeOffComparison,
  type Paper,
} from './api.ts'
import { Choices } from './Choices.tsx'
import { Citations } from './Citations.tsx'
import { canTakeOff } from './comparisonList.ts'
import { useLibrary } from './library.ts'
import { ReadingProgress } from './ReadingProgress.tsx'
import { TagChoices } from './Tags.tsx'
import { useWork } from './useWork.ts'

/**
 * The part of a paper that is unfolded, only one at a time. The tags unfold under the line that lists
 * them, or under the buttons when there is no such line yet. They stay where the user opened them.
 */
export type OpenPart = 'collections' | 'tags' | 'tag line' | 'citation' | null

type Props = {
  paper: Paper
  titleId: string
  /**
   * True in the paper's own window. There, a button compares the paper, which a box does in a list.
   * Reading progress is for the lists.
   */
  isOpen?: boolean
  open: OpenPart
  setOpen: (part: OpenPart) => void
  /** True if the tags above have their own button to change them. */
  hasTagLine?: boolean
  onRemoved?: () => void
}

/** The buttons under a paper: save it, remove it, organise it and cite it. */
export function PaperActions({
  paper,
  titleId,
  isOpen,
  open,
  setOpen,
  hasTagLine,
  onRemoved,
}: Props) {
  const { collections } = useLibrary()
  const { run, isBusy, message } = useWork()
  // True while we ask whether the user really wants to remove the paper.
  const [isAsking, setIsAsking] = useState(false)
  const save = useRef<HTMLButtonElement>(null)

  const toggle = (part: OpenPart) => setOpen(open === part ? null : part)

  // What the user would lose for good. The rest can be done again with a click.
  const losses = [
    paper.collection_ids.length > 0 && 'its place in your collections',
    paper.note && 'your note',
    paper.saved_method && 'its saved methodology',
    paper.tags.length > 0 && 'its tags',
    paper.reading_status && 'your reading progress',
    // A paper on the comparison list keeps these two.
    paper.has_profile && !paper.is_listed && 'its answers',
    paper.full_text === 'yours' && !paper.is_listed && 'Episteme’s copy of your PDF',
  ].filter((loss) => typeof loss === 'string')

  function remove() {
    setIsAsking(false)
    save.current?.focus()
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
        <button
          ref={save}
          type="button"
          className="small"
          aria-describedby={titleId}
          aria-pressed={paper.is_saved}
          title={paper.is_saved ? 'Click to remove it from My papers' : undefined}
          disabled={isBusy}
          onClick={() => {
            if (!paper.is_saved) void run(() => savePaper(paper.id))
            else if (losses.length > 0) setIsAsking(true)
            else remove()
          }}
        >
          {paper.is_saved ? 'Saved' : 'Save'}
        </button>
        {/* A paper can be compared without being saved. */}
        {isOpen && (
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
        {paper.is_saved && !hasTagLine && (
          <button
            type="button"
            className="small"
            aria-describedby={titleId}
            aria-expanded={open === 'tags'}
            onClick={() => toggle('tags')}
          >
            {paper.tags.length > 0 ? 'Change tags' : 'Add tags'}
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
          {names.length > 0 && <span className="facts">In {names.join(', ')}</span>}
          {paper.is_listed && (
            <span className="facts">
              On your <a href="#compare">comparison list</a>
            </span>
          )}
        </span>
      </div>

      {isAsking && paper.is_saved && (
        <AskFirst
          losses={losses}
          onRemove={remove}
          onKeep={() => {
            setIsAsking(false)
            save.current?.focus()
          }}
        />
      )}

      {paper.is_saved && !isOpen && (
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
          example="Such as Thesis"
          longest={100}
          onAdd={(name) =>
            run(async () => {
              const collection = await createCollection(name)
              await addToCollection(collection.id, paper.id)
            })
          }
        />
      )}
      {paper.is_saved && open === 'tags' && <TagChoices paper={paper} />}
      {open === 'citation' && <Citations paperIds={[paper.id]} />}
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </div>
  )
}

type AskProps = { losses: string[]; onRemove: () => void; onKeep: () => void }

/** Asks before anything is deleted for good. */
function AskFirst({ losses, onRemove, onKeep }: AskProps) {
  const question = useId()
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => keep.current?.focus(), [])

  function press(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    // Only answers the question. The window around the paper would close as well.
    event.stopPropagation()
    onKeep()
  }

  return (
    <div className="sure" role="alertdialog" aria-labelledby={question} onKeyDown={press}>
      <p id={question}>This also deletes {new Intl.ListFormat('en-GB').format(losses)}.</p>
      <div className="row">
        <button type="button" className="small" onClick={onRemove}>
          Remove it
        </button>
        <button ref={keep} type="button" className="small" onClick={onKeep}>
          Keep it
        </button>
      </div>
    </div>
  )
}
