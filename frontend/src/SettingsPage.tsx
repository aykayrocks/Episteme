import { useEffect, useRef, useState } from 'react'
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
    why: 'Optional. A second AI for short texts, used only when Gemini is slow. To stop using it, remove the key.',
  },
]

export function SettingsPage() {
  const look = useLook()
  const [saved, setSaved] = useState<Partial<Record<Service, boolean>>>({})
  const change = (service: Service, isSaved: boolean) =>
    setSaved((all) => ({ ...all, [service]: isSaved }))

  useEffect(() => {
    let isHere = true
    for (const { service } of KEYS) {
      isKeySaved(service).then(
        (isSaved) => isHere && change(service, isSaved),
        // The foot of the page says so when the backend has stopped.
        () => undefined,
      )
    }
    return () => {
      isHere = false
    }
  }, [])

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
            <KeySetting key={one.service} {...one} isSaved={saved[one.service]} onChange={change} />
          ))}
          <p className="facts key-note">(Your keys stay in this computer’s password store.)</p>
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

type KeyProps = (typeof KEYS)[number] & {
  /** undefined means that we do not know yet. */
  isSaved: boolean | undefined
  onChange: (service: Service, isSaved: boolean) => void
}

function KeySetting({ service, name, why, limits, isSaved, onChange }: KeyProps) {
  const [isOpen, setIsOpen] = useState(false)
  // The form asks about a second key after the first one is saved, so it keeps what it was opened for.
  const [isChange, setIsChange] = useState(false)
  const [message, setMessage] = useState('')
  const opener = useRef<HTMLButtonElement>(null)

  function remove() {
    if (!window.confirm(`Remove your ${name} key from this computer?`)) return
    setMessage('')
    forgetKey(service).then(
      ({ saved }) => onChange(service, saved),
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
            {isSaved !== undefined && (isSaved ? 'Added' : 'Not added')}
          </span>
          <p className="facts">{why}</p>
          {limits && <p className="facts">{limits}</p>}
        </div>
        <div className="row">
          <button
            ref={opener}
            type="button"
            aria-label={`${isSaved ? 'Change' : 'Add'} ${name} key`}
            aria-expanded={isOpen}
            onClick={() => {
              setIsChange(isSaved === true)
              setIsOpen(!isOpen)
            }}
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
      {service === 'groq' && isSaved && <GroqOff />}
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
      {isOpen && (
        <KeyForm
          service={service}
          isChange={isChange}
          takesFocus
          onKey={(added) => onChange(added, true)}
          onSaved={() => {
            setIsOpen(false)
            opener.current?.focus()
          }}
        />
      )}
    </div>
  )
}

/** An older Episteme could keep a Groq key without using it. That stays so until the user says yes. */
function GroqOff() {
  const [isOff, setIsOff] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let isHere = true
    isGroqUsed().then(
      (on) => isHere && setIsOff(!on),
      () => undefined,
    )
    return () => {
      isHere = false
    }
  }, [])

  function turnOn() {
    setMessage('')
    allowGroq().then(
      (on) => setIsOff(!on),
      (error: unknown) =>
        setMessage(error instanceof Problem ? error.message : 'Something went wrong.'),
    )
  }

  if (!isOff) return null
  return (
    <>
      <p className="row">
        Episteme does not use this key yet.
        <button type="button" onClick={turnOn}>
          Use it
        </button>
      </p>
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </>
  )
}
