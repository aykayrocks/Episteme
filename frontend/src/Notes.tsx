import { useRef, useState, type FormEvent } from 'react'
import { addNote, changeNote, deleteNote, type Note, type Paper } from './api.ts'
import { dayOf } from './dates.ts'
import { useLibrary } from './library.ts'
import { unsavedNotes } from './unsavedNotes.ts'
import { useWork } from './useWork.ts'

const LONGEST = 20_000

/** Notes are only for a paper in My papers, where the user finds them again. */
export function YourNotes({ paper: given }: { paper: Paper }) {
  const paper = useLibrary().withLatest(given)
  return (
    <section className="answer notes" aria-labelledby="notes-title">
      <h2 id="notes-title">Your notes</h2>
      {paper.is_saved ? (
        <Notes paper={paper} />
      ) : (
        <p className="facts">Save this paper to add notes</p>
      )}
    </section>
  )
}

function Notes({ paper }: { paper: Paper }) {
  const { run, isBusy, message } = useWork()
  const [text, setText] = useState(unsavedNotes.get(paper.id) ?? '')
  const field = useRef<HTMLTextAreaElement>(null)

  function write(words: string) {
    setText(words)
    if (words) unsavedNotes.set(paper.id, words)
    else unsavedNotes.delete(paper.id)
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    if (await run(() => addNote(paper.id, text))) {
      write('')
      field.current?.focus()
    }
  }

  return (
    <>
      <form onSubmit={(event) => void add(event)}>
        <textarea
          ref={field}
          rows={3}
          aria-label="A new note"
          placeholder="Write a note. Only you see it."
          maxLength={LONGEST}
          value={text}
          onChange={(event) => write(event.target.value)}
        />
        <div className="row">
          <button type="submit" className="small" disabled={isBusy || !text.trim()}>
            Add note
          </button>
          {text.trim() && <span className="facts">Not saved yet</span>}
        </div>
      </form>
      {paper.notes.length > 0 && (
        <ol>
          {paper.notes.map((note) => (
            <li key={note.id}>
              <OneNote
                note={note}
                isBusy={isBusy}
                onChange={(words) => run(() => changeNote(paper.id, note.id, words))}
                onDelete={async () => {
                  if (await run(() => deleteNote(paper.id, note.id))) field.current?.focus()
                }}
              />
            </li>
          ))}
        </ol>
      )}
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </>
  )
}

type OneProps = {
  note: Note
  isBusy: boolean
  /** Resolves to true if it worked. */
  onChange: (text: string) => Promise<boolean>
  onDelete: () => Promise<void>
}

function OneNote({ note, isBusy, onChange, onDelete }: OneProps) {
  const [state, setState] = useState<'shown' | 'editing' | 'sure'>('shown')
  const [text, setText] = useState(note.text)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (await onChange(text)) setState('shown')
  }

  if (state === 'editing') {
    return (
      <form onSubmit={(event) => void save(event)}>
        <textarea
          rows={4}
          autoFocus
          aria-label="Change this note"
          maxLength={LONGEST}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="row">
          <button type="submit" className="small" disabled={isBusy || !text.trim()}>
            Save note
          </button>
          <button type="button" className="small" onClick={() => setState('shown')}>
            Cancel
          </button>
        </div>
      </form>
    )
  }
  return (
    <>
      <p className="note">{note.text}</p>
      <p className="facts">
        {state === 'sure' ? (
          <>
            <span>Delete this note?</span>
            <button type="button" className="link" disabled={isBusy} onClick={() => void onDelete()}>
              Delete it
            </button>
            <button type="button" className="link" autoFocus onClick={() => setState('shown')}>
              Keep it
            </button>
          </>
        ) : (
          <>
            {note.written_at && <span>{dayOf(note.written_at)}</span>}
            <button
              type="button"
              className="link"
              onClick={() => {
                setText(note.text)
                setState('editing')
              }}
            >
              Edit
            </button>
            <button type="button" className="link" onClick={() => setState('sure')}>
              Delete
            </button>
          </>
        )}
      </p>
    </>
  )
}
