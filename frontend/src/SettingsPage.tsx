import { useEffect, useState } from 'react'
import { allowGroq, forgetKey, isGroqUsed, isKeySaved, Problem, type Service } from './api.ts'
import { KeyForm } from './KeyForm.tsx'
import { setLook, useLook, type Look } from './look.ts'

const KEYS: { service: Service; name: string; why: string; limits?: string }[] = [
  {
    service: 'gemini',
    name: 'Gemini',
    why: 'Google’s AI. It explains papers and compares them.',
    limits:
      'A free key allows about 20 requests a day for each of Google’s models. A slow model can take an extra one. Google may use what it receives to improve its products.',
  },
  {
    service: 'openalex',
    name: 'OpenAlex',
    why: 'Finds the papers. It works without a key. With one you get about 1,000 searches a day instead of 100.',
  },
  {
    service: 'groq',
    name: 'Groq',
    why: 'A second AI that is faster with short texts.',
  },
]

export function SettingsPage() {
  const look = useLook()

  return (
    <>
      <h2 className="page-title handwritten">Settings</h2>
      <section className="setting" aria-labelledby="keys">
        <div>
          <h3 id="keys">Keys</h3>
          <p className="facts">Free, and none needs a payment card.</p>
        </div>
        <div>
          {KEYS.map((one) => (
            <KeySetting key={one.service} {...one} />
          ))}
          <p className="facts">Your keys stay in this computer’s password store.</p>
        </div>
      </section>
      <section className="setting" aria-labelledby="look">
        <div>
          <h3 id="look">Look</h3>
          <p className="facts">How Episteme looks on this device.</p>
        </div>
        <div>
          <select
            aria-labelledby="look"
            value={look}
            onChange={(event) => setLook(event.target.value as Look)}
          >
            <option value="device">Same as device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>
      </section>
    </>
  )
}

function KeySetting({ service, name, why, limits }: (typeof KEYS)[number]) {
  // null means that we do not know yet.
  const [isSaved, setIsSaved] = useState<boolean | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let isHere = true
    isKeySaved(service).then(
      (saved) => isHere && setIsSaved(saved),
      // The foot of the page says so when the backend has stopped.
      () => undefined,
    )
    return () => {
      isHere = false
    }
  }, [service])

  function remove() {
    if (!window.confirm(`Remove your ${name} key from this computer?`)) return
    setMessage('')
    forgetKey(service).then(
      ({ saved }) => setIsSaved(saved),
      (error: unknown) =>
        setMessage(error instanceof Problem ? error.message : 'Something went wrong.'),
    )
  }

  return (
    <div className="key">
      <div className="key-row">
        <div>
          <strong>{name}</strong>{' '}
          <span className="facts" role="status">
            {isSaved !== null && (isSaved ? 'Added' : 'Not added')}
          </span>
          <p className="facts">{why}</p>
          {limits && <p className="facts">{limits}</p>}
        </div>
        <div className="row">
          <button
            type="button"
            aria-label={`${isSaved ? 'Change' : 'Add'} ${name} key`}
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
          >
            {isSaved ? 'Change key' : 'Add key'}
          </button>
          {isSaved && (
            <button type="button" aria-label={`Remove ${name} key`} onClick={remove}>
              Remove
            </button>
          )}
        </div>
      </div>
      {service === 'groq' && <GroqChoice hasKey={isSaved === true} />}
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
      {isOpen && (
        <KeyForm
          service={service}
          isChange={isSaved === true}
          takesFocus
          onSaved={() => {
            setIsSaved(true)
            setIsOpen(false)
          }}
        />
      )}
    </div>
  )
}

/** A key alone sends nothing to Groq. The user decides that here. */
function GroqChoice({ hasKey }: { hasKey: boolean }) {
  // null means that we do not know yet.
  const [isOn, setIsOn] = useState<boolean | null>(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let isHere = true
    isGroqUsed().then(
      (on) => isHere && setIsOn(on),
      () => undefined,
    )
    return () => {
      isHere = false
    }
  }, [])

  function change(on: boolean) {
    setMessage('')
    allowGroq(on).then(setIsOn, (error: unknown) =>
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.'),
    )
  }

  return (
    <>
      <label className="use">
        <input
          type="checkbox"
          checked={isOn === true}
          disabled={isOn === null}
          onChange={(event) => change(event.target.checked)}
        />
        Send short texts to Groq when Gemini is slow
      </label>
      {!hasKey && <p className="facts">It needs a Groq key.</p>}
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </>
  )
}
