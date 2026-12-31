import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { isVisitor, useAccount } from './account.ts'
import { isKeySaved, Problem, saveKey, type Service } from './api.ts'
import { goToSignIn } from './signIn.ts'

const ABOUT: Record<Service, { name: string; page: string; why: ReactNode }> = {
  openalex: {
    name: 'OpenAlex',
    page: 'https://openalex.org/settings/api-key',
    why: (
      <p>
        Papers come from OpenAlex, which allows about 100 searches a day without a key. A free key
        gives you about 1,000, and needs no card.
      </p>
    ),
  },
  gemini: {
    name: 'Gemini',
    page: 'https://aistudio.google.com/apikey',
    why: (
      <>
        <p>
          Gemini is Google’s AI. It writes the answers in a profile. A free key is enough for about
          20 to 40 profiles or questions a day, and needs no card.
        </p>
        <h3>Before you add a key</h3>
        <ul>
          <li>You must be 18 or older.</li>
          <li>
            Do not use a free key with Episteme in the European Economic Area, Switzerland or the
            United Kingdom. Google asks for its paid service there.
          </li>
          <li>
            Google says Gemini is for professional or business use, not consumer use. It has not
            said whether studying counts, so read{' '}
            <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">
              Google’s terms
            </a>{' '}
            and decide for yourself.
          </li>
          <li>
            Google may use what you send to improve its products, and people may read it. Send only
            papers you have the right to share, such as those marked CC BY. Do not send papers that
            are secret, not published yet or full of personal details, or PDFs from a library
            subscription unless the library allows it.
          </li>
        </ul>
        <p>Searching, saving papers and taking notes work without this key.</p>
      </>
    ),
  },
  groq: {
    name: 'Groq',
    page: 'https://console.groq.com/keys',
    why: (
      <>
        <p>
          Groq runs an open AI model very fast. When Gemini is slow, Episteme can ask Groq too. The
          free plan needs no card, but takes only short texts: abstracts, papers of up to about four
          pages, and comparisons of a few papers.
        </p>
        <ul>
          <li>You must be 18 or older.</li>
          <li>
            Groq says its service is not for consumer use. Read{' '}
            <a
              href="https://console.groq.com/docs/legal/services-agreement"
              target="_blank"
              rel="noreferrer"
            >
              Groq’s terms
            </a>{' '}
            and decide for yourself whether studying counts.
          </li>
          <li>
            Groq says it does not train AI on what you send. It may keep it for up to 30 days to
            look into problems or abuse.
          </li>
        </ul>
      </>
    ),
  },
}

type Props = {
  service: Service
  /** True if the form appears as the answer to a press, so that a screen reader goes to it. */
  takesFocus?: boolean
  /** True if the new key takes the place of an old one. */
  isChange?: boolean
  /** Said instead of our usual title, and right below it. */
  title?: string
  intro?: ReactNode
  /** Called for each key, when there may still be a question about the next one. */
  onKey?: (service: Service) => void
  /** Called when there is nothing more to ask. */
  onSaved: () => void
  /** Shows a button to go on without a key. */
  onSkip?: () => void
}

/**
 * Asks for the user's own free key, only when they need it. After a first Gemini key it offers a Groq
 * key too, which helps when Gemini is slow.
 */
export function KeyForm(props: Props) {
  const { service, takesFocus, isChange = false, title, intro, onKey, onSaved, onSkip } = props
  const [offersGroq, setOffersGroq] = useState(false)
  const isStranger = isVisitor(useAccount())

  async function finish() {
    onKey?.(service)
    // If we cannot tell, we do not ask.
    const hasGroq = service !== 'gemini' || isChange || (await isKeySaved('groq').catch(() => true))
    if (hasGroq) onSaved()
    else setOffersGroq(true)
  }

  function signIn() {
    onSkip?.()
    goToSignIn()
  }

  if (isStranger) {
    return (
      <section className="panel" aria-label="Sign in first">
        {title && <h2>{title}</h2>}
        {intro}
        <p>
          With your own free {ABOUT[service].name} key you can go on. Sign in first, because the key
          belongs to your account.
        </p>
        <button type="button" className="primary" onClick={signIn}>
          Sign in
        </button>
        {onSkip && (
          <button type="button" onClick={onSkip}>
            Not now
          </button>
        )}
      </section>
    )
  }
  if (!offersGroq) {
    return (
      <OneKey
        key={service}
        service={service}
        title={title ?? `${isChange ? 'Change your' : 'Add your free'} ${ABOUT[service].name} key`}
        intro={intro}
        takesFocus={takesFocus}
        onSaved={finish}
        onSkip={onSkip}
      />
    )
  }
  return (
    <OneKey
      key="groq-too"
      service="groq"
      title="Your Gemini key is added. Add a Groq key too?"
      takesFocus
      isOptional
      onSaved={() => {
        onKey?.('groq')
        onSaved()
      }}
      onSkip={onSaved}
    />
  )
}

type OneKeyProps = {
  service: Service
  title: string
  intro?: ReactNode
  takesFocus?: boolean
  isOptional?: boolean
  onSaved: () => void | Promise<void>
  onSkip?: () => void
}

function OneKey({ service, title, intro, takesFocus, isOptional, onSaved, onSkip }: OneKeyProps) {
  const [key, setKey] = useState('')
  const [message, setMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const { name, page, why } = ABOUT[service]
  const { is_online } = useAccount()
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (takesFocus) heading.current?.focus()
  }, [takesFocus])

  async function save(event: FormEvent) {
    event.preventDefault()
    setIsSaving(true)
    setMessage('')
    try {
      await saveKey(service, key)
      await onSaved()
    } catch (error) {
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
      setIsSaving(false)
    }
  }

  return (
    <section className="panel" aria-labelledby={`${service}-key`}>
      <h2 ref={heading} id={`${service}-key`} tabIndex={-1}>
        {title}
      </h2>
      {intro}
      {isOptional && (
        <p>
          <strong>This one is optional.</strong> You can also add it later in Settings.
        </p>
      )}
      {why}
      <ol>
        <li>
          Open{' '}
          <a href={page} target="_blank" rel="noreferrer">
            your {name} key page
          </a>{' '}
          and sign in, or create a free account.
        </li>
        <li>Copy the key, or create one if there is none.</li>
        <li>Paste it here and press Save.</li>
      </ol>
      <form className="search-row" onSubmit={save}>
        <input
          type="password"
          aria-label={`${name} key`}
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
      <p className="facts">
        {is_online
          ? 'The key stays locked in this browser.'
          : 'The key stays in this computer’s password store.'}
      </p>
      {onSkip && (
        <button type="button" onClick={onSkip}>
          Not now
        </button>
      )}
    </section>
  )
}
