import { useAccount } from './account.ts'
import { googleAddress, leaveForGoogle } from './signIn.ts'

const NEWS: Record<string, string> = {
  cancelled: 'You came back before Google was finished, so you are not signed in.',
  failed: 'Signing in did not work this time. Please try again.',
  deleted:
    'Your account and everything in it is deleted. Google may still list Episteme among your connected apps.',
}

const CONNECTIONS = 'https://myaccount.google.com/connections'

type Props = {
  isNew?: boolean
  /** What has just happened, if anything. One of the names above. */
  news?: string
}

/** Signing in and making an account are the same thing for Google. Only our words differ. */
export function SignInPage({ isNew = false, news }: Props) {
  const { is_signed_in, name, tries_left } = useAccount()
  if (is_signed_in) {
    return (
      <div className="gate">
        <div className="card">
          <h2 className="handwritten">You are signed in</h2>
          <p>You use Episteme as {name}.</p>
          <p>
            <a href="#my-papers">Go to My papers</a>
          </p>
        </div>
      </div>
    )
  }
  const isGone = news === 'deleted'
  return (
    <div className="gate">
      <div className="card">
        <h2 className="handwritten">{isGone ? 'Goodbye' : isNew ? 'Create your account' : 'Welcome back'}</h2>
        {news && NEWS[news] && (
          <div className="card-news" role="status">
            <p>{NEWS[news]}</p>
            {isGone && (
              <p>
                <a href={CONNECTIONS} target="_blank" rel="noreferrer">
                  Remove it there
                </a>
              </p>
            )}
          </div>
        )}
        {isNew ? (
          <>
            <p>It is free, and you need no new password. You use your Google account.</p>
            <ul>
              <li>Your papers and notes open on all your devices.</li>
              {tries_left > 0 && (
                <li>You can try the AI {tries_left} times for free, without a key of your own.</li>
              )}
            </ul>
          </>
        ) : (
          !isGone && <p>Your papers, notes and comparisons are where you left them.</p>
        )}
        <a className="button primary" href={googleAddress()} onClick={() => leaveForGoogle()}>
          {isNew ? 'Continue with Google' : 'Sign in with Google'}
        </a>
        {isNew ? (
          <>
            <p className="facts">
              Episteme sees your name and email address. It never sees your Google password.{' '}
              <a href="#privacy">More about your privacy</a>
            </p>
            <p>
              Already have one? <a href="#sign-in">Sign in</a>
            </p>
          </>
        ) : (
          <p>
            New here? <a href="#sign-up">Create an account</a>
          </p>
        )}
        <p>
          <a href="#question">Search without signing in</a>
        </p>
      </div>
    </div>
  )
}
