import { useEffect, useRef, useState } from 'react'
import { useAccount } from './account.ts'
import { deleteAccount, Problem, signOut } from './api.ts'
import { driveAddress, leaveForGoogle, startAgain } from './signIn.ts'

/** Who is signed in, or the way to do so. */
export function AccountSetting({ news }: { news?: string }) {
  const { is_signed_in, name, email } = useAccount()
  const [problem, setProblem] = useState('')

  function leave() {
    signOut().then(
      () => startAgain('#'),
      (error: unknown) => setProblem(explain(error)),
    )
  }

  return (
    <section className="setting" aria-labelledby="account">
      <div>
        <h3 id="account">Account</h3>
      </div>
      <div>
        {news === 'other-account' && (
          <p className="problem" role="alert">
            You picked another Google account. Your Drive has to belong to the account you signed in
            with.
          </p>
        )}
        {is_signed_in ? (
          <>
            <p>
              <strong>{name}</strong>
            </p>
            <p className="facts">{email}, from Google</p>
            <p className="row">
              <button type="button" onClick={leave}>
                Sign out
              </button>
            </p>
          </>
        ) : (
          <>
            <p>You are not signed in. You can search, but you can’t save papers yet.</p>
            <p className="row">
              <a className="button primary" href="#sign-in">
                Sign in
              </a>
              <a className="button" href="#sign-up">
                Create an account
              </a>
            </p>
          </>
        )}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>
    </section>
  )
}

export function DriveSetting() {
  const { has_drive } = useAccount()
  return (
    <section className="setting" aria-labelledby="drive">
      <div>
        <h3 id="drive">Google Drive</h3>
        <p className="facts">Where your PDFs are kept.</p>
      </div>
      <div>
        <p>
          <strong>{has_drive ? 'Connected' : 'Not connected'}</strong>
        </p>
        <p className="facts">
          {has_drive ? 'This happened when you signed in. ' : ''}
          Episteme can open only the files that you pick, and the ones it puts there itself.
        </p>
        {!has_drive && (
          <p className="row">
            <a className="button" href={driveAddress()} onClick={() => leaveForGoogle('drive')}>
              Connect Google Drive
            </a>
          </p>
        )}
      </div>
    </section>
  )
}

export function DeleteSetting() {
  const [step, setStep] = useState<'start' | 'sure' | 'busy'>('start')
  const [problem, setProblem] = useState('')
  const opener = useRef<HTMLButtonElement>(null)
  const keeper = useRef<HTMLButtonElement>(null)
  const wasAsked = useRef(false)

  // The pressed button is gone. The safe answer gets the focus, so that Enter deletes nothing.
  useEffect(() => {
    if (step === 'sure') {
      wasAsked.current = true
      keeper.current?.focus()
    } else if (step === 'start' && wasAsked.current) opener.current?.focus()
  }, [step])

  function leave() {
    setStep('busy')
    setProblem('')
    deleteAccount().then(
      ({ is_google_done }) =>
        startAgain(is_google_done ? '#sign-in/deleted' : '#sign-in/deleted-but-listed'),
      (error: unknown) => {
        setProblem(explain(error))
        setStep('sure')
      },
    )
  }

  return (
    <section className="setting" aria-labelledby="delete">
      <div>
        <h3 id="delete">Delete account</h3>
      </div>
      <div>
        <p className="facts" id="what-goes">
          This deletes your account and everything in it: saved papers, notes, lists, comparisons,
          trend reports and saved gaps. It can’t be undone. The files in your Google Drive stay there.
        </p>
        {step === 'start' ? (
          <p className="row">
            <button
              ref={opener}
              type="button"
              className="danger"
              aria-describedby="what-goes"
              onClick={() => setStep('sure')}
            >
              Delete my account
            </button>
          </p>
        ) : (
          <div role="group" aria-labelledby="sure">
            <p>
              <strong id="sure">Delete your account for good?</strong>
            </p>
            <p className="row">
              <button
                ref={keeper}
                type="button"
                disabled={step === 'busy'}
                onClick={() => setStep('start')}
              >
                Keep my account
              </button>
              <button type="button" className="danger" disabled={step === 'busy'} onClick={leave}>
                {step === 'busy' ? 'Deleting…' : 'Yes, delete it'}
              </button>
            </p>
          </div>
        )}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>
    </section>
  )
}

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'
