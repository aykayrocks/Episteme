import { useId, useState, type FormEvent } from 'react'
import { createCollection, Problem, type Collection } from './api.ts'

type Props = {
  /** The list exists now. The library does not know it yet. */
  onMade: (list: Collection) => Promise<unknown>
  onBack?: () => void
}

/** Asks for a name, and makes a list with it. */
export function NewListForm({ onMade, onBack }: Props) {
  const field = useId()
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)

  async function create(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setMessage('Type a name first.')
      return
    }
    setIsBusy(true)
    setMessage('')
    try {
      await onMade(await createCollection(name.trim()))
    } catch (error) {
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <form className="new-list" onSubmit={(event) => void create(event)}>
      <label htmlFor={field}>Name of the list</label>
      <input
        id={field}
        type="text"
        autoFocus
        autoComplete="off"
        maxLength={100}
        placeholder="Such as Thesis"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="row">
        {onBack && (
          <button type="button" onClick={onBack}>
            Back
          </button>
        )}
        <button type="submit" className="primary" disabled={isBusy}>
          Create
        </button>
      </div>
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </form>
  )
}
