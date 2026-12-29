import { useEffect, useRef, useState, type ReactNode } from 'react'
import { loadAccount, useAccount } from './account.ts'
import { isKeySaved } from './api.ts'
import { KeyForm } from './KeyForm.tsx'
import { answerSearchKey, useNeedsSearchKey } from './searchKey.ts'
import { driveAddress, forgetTrip, leaveForGoogle, readTrip } from './signIn.ts'

/**
 * What Episteme asks by itself, one thing at a time: right after signing in for Google Drive and a
 * Gemini key, and for an OpenAlex key when the free searches of the day are used up.
 */
export function Questions() {
  const { is_signed_in, has_drive } = useAccount()
  const [trip] = useState(readTrip)
  const [wantsDrive, setWantsDrive] = useState(trip !== null)
  const [needsGemini, setNeedsGemini] = useState(false)
  const needsSearchKey = useNeedsSearchKey()

  useEffect(() => {
    if (!is_signed_in) return
    forgetTrip()
    if (trip !== 'sign_in') return
    // If we cannot tell, we do not ask.
    isKeySaved('gemini').then(
      (isSaved) => setNeedsGemini(!isSaved),
      () => undefined,
    )
  }, [is_signed_in, trip])

  if (wantsDrive && is_signed_in && !has_drive) {
    return <DriveQuestion key="drive" onClose={() => setWantsDrive(false)} />
  }
  if (needsGemini && is_signed_in) {
    return <GeminiQuestion key="gemini" onClose={() => setNeedsGemini(false)} />
  }
  if (needsSearchKey) {
    return (
      <Question key="openalex" name="Add an OpenAlex key" onClose={() => answerSearchKey(false)}>
        <KeyForm
          service="openalex"
          takesFocus
          title="You have used today’s free searches"
          intro={<p>To keep searching now, add a free OpenAlex key. Or wait until {newDay()}.</p>}
          onSaved={() => answerSearchKey(true)}
          onSkip={() => answerSearchKey(false)}
        />
      </Question>
    )
  }
  return null
}

/** Google's page has a box for Drive that is easy to miss. So ask again. */
function DriveQuestion({ onClose }: { onClose: () => void }) {
  return (
    <Question name="Google Drive" onClose={onClose}>
      <h2 className="handwritten">Connect your Google Drive?</h2>
      <p>
        You are signed in, but your Google Drive is not connected. Episteme needs it to keep your PDFs.
        Everything else works without it.
      </p>
      <p>
        On Google’s next page, <strong>tick the box for Google Drive</strong>. Episteme can open only the
        files that you pick, and the ones it puts there itself.
      </p>
      <a className="button primary" href={driveAddress()} onClick={() => leaveForGoogle()}>
        Connect Google Drive
      </a>
      <button type="button" onClick={onClose}>
        Not now
      </button>
      <p className="facts">You can also do this later in Settings.</p>
    </Question>
  )
}

/** The form is long, because of Google's rules. So first a short question, then the form. */
function GeminiQuestion({ onClose }: { onClose: () => void }) {
  const { tries_left } = useAccount()
  const [isAdding, setIsAdding] = useState(false)
  return (
    <Question name="Add a Gemini key" onClose={onClose}>
      {isAdding ? (
        <KeyForm
          service="gemini"
          takesFocus
          onKey={() => void loadAccount()}
          onSaved={onClose}
          onSkip={onClose}
        />
      ) : (
        <>
          <h2 className="handwritten">Add your free Gemini key?</h2>
          <p>
            Gemini is Google’s AI. Episteme needs it to explain papers and compare them. A key is free,
            and needs no card. Searching and saving papers work without it.
          </p>
          {tries_left > 0 && (
            <p>
              You can also try the AI {tries_left === 1 ? 'once' : `${tries_left} times`} without a key.
            </p>
          )}
          <button type="button" className="primary" onClick={() => setIsAdding(true)}>
            Add a key
          </button>
          <button type="button" onClick={onClose}>
            Not now
          </button>
          <p className="facts">You can also do this later in Settings.</p>
        </>
      )}
    </Question>
  )
}

type Props = { name: string; onClose: () => void; children: ReactNode }

function Question({ name, onClose, children }: Props) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    // It lies on top of everything, also of an open paper, and only it can be used.
    if (!box.current?.open) box.current?.showModal()
  }, [])
  return (
    <dialog ref={box} className="card ask" aria-label={name} onClose={onClose}>
      {children}
    </dialog>
  )
}

/** When OpenAlex starts to count again, which is midnight in UTC, on the user's own clock. */
function newDay(): string {
  const now = new Date()
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return next.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })
}
