import { useEffect, useRef, useState } from 'react'
import { useAccount } from './account.ts'
import { acceptTryRules, Problem } from './api.ts'

/** Says that the next use of the AI takes a free try. Shows nothing to people with a key. */
export function TriesLeft() {
  const { tries_left } = useAccount()
  if (!tries_left) return null
  return (
    <p className="facts">
      {tries_left === 1
        ? 'This uses your last free try.'
        : `This uses 1 of your ${tries_left} free tries.`}{' '}
      After that, you add a free Gemini key of your own.
    </p>
  )
}

type Props = {
  onAccepted: () => void
  /** The person would rather add a key of their own. */
  onOwnKey: () => void
}

/** What somebody has to know and confirm before their first free try. */
export function TryRules({ onAccepted, onOwnKey }: Props) {
  const { tries_left } = useAccount()
  const [isAdult, setIsAdult] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  async function accept() {
    setIsBusy(true)
    setProblem('')
    try {
      await acceptTryRules()
      onAccepted()
    } catch (error) {
      setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
      setIsBusy(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="free-try">
      <h2 ref={heading} id="free-try" tabIndex={-1}>
        Before your first free try
      </h2>
      <p>
        You have {tries_left} free {tries_left === 1 ? 'try' : 'tries'} of Gemini, Google’s AI. One
        profile or one question is one try.
      </p>
      <ul>
        <li>The text of the paper goes to Google.</li>
        <li>
          <strong>Google may use it to improve its products, and people at Google may read it.</strong>{' '}
          Do not send a paper that is secret, not published yet or full of personal details, or one
          that you may not share.
        </li>
        <li>
          Google says Gemini is for professional or business use, not consumer use. Read{' '}
          <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">
            Google’s terms
          </a>
          .
        </li>
      </ul>
      <label className="check">
        <input type="checkbox" checked={isAdult} onChange={(event) => setIsAdult(event.target.checked)} />
        I am 18 or older, and I have read this
      </label>
      <p className="row actions">
        <button
          type="button"
          className="primary"
          disabled={!isAdult || isBusy}
          onClick={() => void accept()}
        >
          Use a free try
        </button>
        <button type="button" className="link" onClick={onOwnKey}>
          Add my own free key instead
        </button>
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  )
}
