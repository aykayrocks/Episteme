import { useState, type FormEvent } from 'react'

type Props = {
  choices: { name: string; isChosen: boolean; toggle: () => void }[]
  isBusy: boolean
  /** Says what the empty box is for, such as "New tag". */
  label: string
  example: string
  longest: number
  /** Resolves to true if it worked. */
  onAdd: (name: string) => Promise<boolean>
}

/** A list of boxes to tick, and a field to add one that is not there yet. */
export function Choices({ choices, isBusy, label, example, longest, onAdd }: Props) {
  const [newName, setNewName] = useState('')

  async function add(event: FormEvent) {
    event.preventDefault()
    if (await onAdd(newName)) setNewName('')
  }

  return (
    <div className="choices">
      {choices.map(({ name, isChosen, toggle }) => (
        <label key={name}>
          <input type="checkbox" checked={isChosen} disabled={isBusy} onChange={toggle} />
          {name}
        </label>
      ))}
      <form className="row" onSubmit={(event) => void add(event)}>
        <input
          type="text"
          aria-label={label}
          placeholder={example}
          maxLength={longest}
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
        />
        <button type="submit" className="small" disabled={isBusy || !newName.trim()}>
          Add
        </button>
      </form>
    </div>
  )
}
