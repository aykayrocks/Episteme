import { setTags, type Paper } from './api.ts'
import { Choices } from './Choices.tsx'
import { listTags, useLibrary } from './library.ts'
import { useWork } from './useWork.ts'

type Props = {
  paper: Paper
  canChange?: boolean
  /** True while the boxes for changing the tags are open under this line. */
  isOpen: boolean
  onToggle: () => void
}

/** The tags of a paper, with a button to change them. */
export function TagLine({ paper, canChange, isOpen, onToggle }: Props) {
  // While the boxes are open the line stays, even when the last tag is unticked.
  if (paper.tags.length === 0 && !isOpen) return null
  return (
    <>
      <p className="facts">
        Tags: {paper.tags.join(', ') || 'none'}{' '}
        {canChange && (
          <button
            type="button"
            className="link"
            aria-expanded={isOpen}
            onClick={onToggle}
          >
            Change tags
          </button>
        )}
      </p>
      {isOpen && <TagChoices paper={paper} />}
    </>
  )
}

/** Every tag that the user has, to tick for this paper, and a field for a new one. */
export function TagChoices({ paper }: { paper: Paper }) {
  const { papers } = useLibrary()
  const { run, isBusy, message } = useWork()
  return (
    <>
      <Choices
        choices={listTags(papers).map((name) => {
          const isChosen = paper.tags.includes(name)
          const tags = isChosen ? paper.tags.filter((tag) => tag !== name) : [...paper.tags, name]
          return { name, isChosen, toggle: () => void run(() => setTags(paper.id, tags)) }
        })}
        isBusy={isBusy}
        label="Name of a new tag"
        example="New tag, such as sleep"
        longest={50}
        onAdd={(name) => run(() => setTags(paper.id, [...paper.tags, name]))}
      />
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </>
  )
}
