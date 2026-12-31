import { addToComparison, setReading, takeOffComparison, type Paper } from './api.ts'
import { Citations } from './Citations.tsx'
import { canTakeOff } from './comparisonList.ts'
import { useLibrary } from './library.ts'
import { ReadingProgress } from './ReadingProgress.tsx'
import { SaveButton } from './SaveButton.tsx'
import { TagChoices } from './Tags.tsx'
import { useWork } from './useWork.ts'

/**
 * The part of a paper that is unfolded, only one at a time. The tags unfold under the line that lists
 * them, or under the buttons when there is no such line yet. They stay where the user opened them.
 */
export type OpenPart = 'tags' | 'tag line' | 'citation' | null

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

/** The buttons under a paper, to organise it and cite it. In its own window, also to save it. */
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
  const toggle = (part: OpenPart) => setOpen(open === part ? null : part)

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
        {isOpen && (
          <SaveButton paper={paper} titleId={titleId} isSmall onRemoved={onRemoved} />
        )}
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

      {paper.is_saved && !isOpen && (
        <ReadingProgress
          paper={paper}
          isBusy={isBusy}
          onChange={(status) => void run(() => setReading(paper.id, status))}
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
