import { useId, useRef, useState, type FormEvent } from 'react'
import { forgetComparison, saveComparison } from './api.ts'
import { useLibrary } from './library.ts'
import { tell } from './news.ts'
import { Popup } from './Popup.tsx'
import { useWork } from './useWork.ts'

/** Saves a comparison under a name. After that it changes the name, or takes it out again. */
export function SaveComparison({ id }: { id: number }) {
  const { savedComparisons } = useLibrary()
  const saved = savedComparisons.find((one) => one.id === id)
  return (
    <NameButton
      id={id}
      name={saved?.name ?? ''}
      label={saved ? 'Saved' : 'Save this comparison'}
      isSaved={saved !== undefined}
    />
  )
}

/** Changes the name of a saved comparison, in the list of them. */
export function RenameComparison({ id, name }: { id: number; name: string }) {
  return <NameButton id={id} name={name} label="Rename" />
}

type Props = {
  id: number
  name: string
  label: string
  /** Only the button on the comparison itself shows this. There it can also take it out. */
  isSaved?: boolean
}

function NameButton({ id, name, label, isSaved }: Props) {
  const { run, isBusy, message } = useWork()
  const [isOpen, setIsOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const isRename = isSaved === undefined

  function close(isByUser: boolean) {
    setIsOpen(false)
    if (isByUser) button.current?.focus({ preventScroll: true })
  }

  async function save(newName: string) {
    if (!(await run(() => saveComparison(id, newName)))) return
    close(true)
    tell(name ? 'Name changed.' : 'Saved in My papers, under “Saved comparisons”.')
  }

  async function takeOut() {
    if (!(await run(() => forgetComparison(id)))) return
    close(true)
    tell('No longer saved. It is still in your History.')
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className={isRename ? 'link' : 'small'}
        aria-label={isRename ? `Rename: ${name}` : undefined}
        aria-pressed={isSaved}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={() => (isOpen ? close(true) : setIsOpen(true))}
      >
        {label}
      </button>
      {isOpen && (
        <Popup
          opener={button}
          title={name ? 'Change the name' : 'Save this comparison'}
          onClose={close}
        >
          <NameForm name={name} isBusy={isBusy} onSave={(newName) => void save(newName)} />
          {isSaved && (
            <div className="popup-end">
              <button type="button" className="link" disabled={isBusy} onClick={() => void takeOut()}>
                Remove from Saved comparisons
              </button>
            </div>
          )}
          {message && (
            <p className="problem" role="alert">
              {message}
            </p>
          )}
        </Popup>
      )}
    </>
  )
}

type FormProps = { name: string; isBusy: boolean; onSave: (name: string) => void }

function NameForm({ name: oldName, isBusy, onSave }: FormProps) {
  const field = useId()
  const [name, setName] = useState(oldName)
  const [isMissing, setIsMissing] = useState(false)

  function submit(event: FormEvent) {
    event.preventDefault()
    setIsMissing(!name.trim())
    if (name.trim()) onSave(name.trim())
  }

  return (
    <form className="new-list" onSubmit={submit}>
      <label htmlFor={field}>Name</label>
      <input
        id={field}
        type="text"
        autoComplete="off"
        maxLength={100}
        placeholder="Such as Models for air pollution"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="row">
        <button type="submit" className="primary" disabled={isBusy}>
          Save
        </button>
      </div>
      {isMissing && (
        <p className="problem" role="alert">
          Type a name first.
        </p>
      )}
    </form>
  )
}
