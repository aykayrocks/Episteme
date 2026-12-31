import { useEffect, useId, useRef, useState } from 'react'
import { isVisitor, readAccount, useAccount } from './account.ts'
import {
  addToCollection,
  removePaper,
  savePaper,
  takeFromCollection,
  type Collection,
  type Paper,
} from './api.ts'
import { readLastList, rememberLastList } from './lastList.ts'
import { useLibrary } from './library.ts'
import { NewListForm } from './NewListForm.tsx'
import { tell } from './news.ts'
import { Popup } from './Popup.tsx'
import { goToSignIn } from './signIn.ts'
import { useWork } from './useWork.ts'

// A list this long needs a field to search it.
const MANY = 6

type Props = { paper: Paper; titleId: string; isSmall?: boolean; onRemoved?: () => void }

/** Saves a paper to one of the user's lists, or takes it out again. */
export function SaveButton({ paper, titleId, isSmall, onRemoved }: Props) {
  const { run, isBusy, message } = useWork()
  const isStranger = isVisitor(useAccount())
  const [open, setOpen] = useState<'lists' | 'new' | 'sure' | null>(null)
  const button = useRef<HTMLButtonElement>(null)

  function close(isByUser: boolean) {
    setOpen(null)
    if (isByUser) button.current?.focus({ preventScroll: true })
  }

  async function save(list: Collection | null) {
    const worked = await run(() => (list ? addToCollection(list.id, paper.id) : savePaper(paper.id)))
    if (!worked) return
    if (list) rememberLastList(list.id)
    close(true)
    tell(list ? `Saved to “${list.name}”.` : 'Saved in My papers.')
  }

  async function takeOut(list: Collection) {
    if (await run(() => takeFromCollection(list.id, paper.id))) {
      tell(`Taken out of “${list.name}”. It is still in My papers.`)
    }
  }

  const losses = listLosses(paper)

  function remove() {
    close(true)
    void run(async () => {
      await removePaper(paper.id)
      onRemoved?.()
      tell('Removed from My papers.')
    })
  }

  const problem = message && (
    <p className="problem" role="alert">
      {message}
    </p>
  )

  return (
    <>
      <button
        ref={button}
        type="button"
        className={isSmall ? 'small' : undefined}
        aria-describedby={titleId}
        aria-pressed={paper.is_saved}
        aria-expanded={open !== null}
        aria-haspopup="dialog"
        disabled={isBusy && !open}
        onClick={() => {
          if (isStranger) goToSignIn()
          else if (open) close(true)
          else setOpen('lists')
        }}
      >
        {paper.is_saved ? 'Saved' : 'Save'}
      </button>
      {!open && problem}
      {open && (
        <Popup
          opener={button}
          title={open === 'new' ? 'Create a list' : open === 'sure' ? 'Remove it?' : 'Save to a list'}
          onClose={close}
        >
          {open === 'lists' && (
            <Lists
              paper={paper}
              isBusy={isBusy}
              onSave={(list) => void save(list)}
              onTakeOut={(list) => void takeOut(list)}
              onNew={() => setOpen('new')}
              onRemove={() => (losses.length > 0 ? setOpen('sure') : remove())}
            />
          )}
          {open === 'new' && (
            <NewListForm
              onBack={() => setOpen('lists')}
              onMade={(list) => {
                // If saving fails, the new list is there to try again.
                setOpen('lists')
                return save(list)
              }}
            />
          )}
          {open === 'sure' && (
            <AskFirst losses={losses} onRemove={remove} onKeep={() => setOpen('lists')} />
          )}
          {problem}
        </Popup>
      )}
    </>
  )
}

/** What the user would lose for good. The rest can be done again with a click. */
function listLosses(paper: Paper): string[] {
  return [
    paper.collection_ids.length > 0 && 'its place in your lists',
    paper.notes.length > 0 && (paper.notes.length === 1 ? 'your note' : 'your notes'),
    paper.saved_method && 'its saved methodology',
    paper.tags.length > 0 && 'its tags',
    paper.reading_status && 'your reading progress',
    // A paper on the comparison list keeps these two.
    paper.has_profile && !paper.is_listed && 'its answers',
    paper.full_text === 'yours' && !paper.is_listed && (readAccount().is_online ? 'the text of your PDF' : 'Episteme’s copy of your PDF'),
  ].filter((loss) => typeof loss === 'string')
}

type ListsProps = {
  paper: Paper
  isBusy: boolean
  /** null saves the paper without putting it in a list. */
  onSave: (list: Collection | null) => void
  onTakeOut: (list: Collection) => void
  onNew: () => void
  onRemove: () => void
}

/** Every list, with a button to save the paper there. The one used last comes first. */
function Lists({ paper, isBusy, onSave, onTakeOut, onNew, onRemove }: ListsProps) {
  const { papers, collections } = useLibrary()
  const [words, setWords] = useState('')
  // It stays in the same order while the box is open.
  const [last] = useState(readLastList)
  const lists = collections
    .toSorted((a, b) => Number(b.id === last) - Number(a.id === last))
    .filter((one) => one.name.toLowerCase().includes(words.trim().toLowerCase()))

  return (
    <>
      {collections.length >= MANY && (
        <input
          type="search"
          aria-label="Find a list"
          placeholder="Find a list"
          value={words}
          onChange={(event) => setWords(event.target.value)}
        />
      )}
      {lists.length > 0 && (
        <ul>
          {lists.map((list) => {
            const isIn = paper.collection_ids.includes(list.id)
            const count = (papers ?? []).filter((one) => one.collection_ids.includes(list.id)).length
            return (
              <li key={list.id}>
                <button
                  type="button"
                  className="pick-row"
                  aria-pressed={isIn}
                  disabled={isBusy}
                  onClick={() => (isIn ? onTakeOut(list) : onSave(list))}
                >
                  <span className="pick-name">
                    {list.name}
                    <small>{count === 1 ? '1 paper' : `${count} papers`}</small>
                  </span>
                  <span className="pick-do">{isIn ? 'Saved' : 'Save'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="popup-end">
        <button type="button" disabled={isBusy} onClick={onNew}>
          + Create list
        </button>
        <button
          type="button"
          className="link"
          disabled={isBusy}
          onClick={() => (paper.is_saved ? onRemove() : onSave(null))}
        >
          {paper.is_saved ? 'Remove from My papers' : 'Save without a list'}
        </button>
      </div>
    </>
  )
}

type AskProps = { losses: string[]; onRemove: () => void; onKeep: () => void }

/** Asks before anything is deleted for good. */
function AskFirst({ losses, onRemove, onKeep }: AskProps) {
  const question = useId()
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => keep.current?.focus(), [])

  return (
    <div role="alertdialog" aria-labelledby={question}>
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
