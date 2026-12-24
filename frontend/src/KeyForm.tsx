import { useState, type FormEvent } from 'react'
import { Problem, saveOpenAlexKey } from './api.ts'

export function KeyForm({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState('')
  const [message, setMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    setIsSaving(true)
    setMessage('')
    try {
      await saveOpenAlexKey(key)
      onSaved()
    } catch (error) {
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
      setIsSaving(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="key-title">
      <h2 id="key-title">Add your free OpenAlex key</h2>
      <p>
        Papers come from OpenAlex, which allows about 100 searches a day without a key. A free
        key gives you about 1,000, and needs no card.
      </p>
      <ol>
        <li>
          Open{' '}
          <a href="https://openalex.org/settings/api-key" target="_blank" rel="noreferrer">
            your OpenAlex key page
          </a>{' '}
          and sign in, or create a free account.
        </li>
        <li>Copy the key.</li>
        <li>Paste it here and press Save.</li>
      </ol>
      <form className="search-row" onSubmit={save}>
        <input
          type="password"
          aria-label="OpenAlex key"
          autoComplete="off"
          maxLength={200}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
        <button type="submit" disabled={isSaving || !key.trim()}>
          Save
        </button>
      </form>
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
      <p className="facts">The key stays in this computer’s password store.</p>
    </section>
  )
}
