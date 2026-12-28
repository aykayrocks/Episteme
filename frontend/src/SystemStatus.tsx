import { useEffect, useState } from 'react'
import { useAccount } from './account.ts'
import { fetchHealth, type Health } from './health.ts'

/** Everything the page can be doing. Exactly one of these is true at any moment. */
type State = { step: 'checking' } | { step: 'answered'; health: Health } | { step: 'unreachable' }

/** The foot of every page: says whether the backend works. */
export function SystemStatus() {
  const [state, setState] = useState<State>({ step: 'checking' })
  const { is_online } = useAccount()
  const [attempt, setAttempt] = useState(1)

  // React runs this after drawing the page, and again whenever `attempt` changes.
  useEffect(() => {
    const controller = new AbortController()

    fetchHealth(controller.signal)
      .then((health) => setState({ step: 'answered', health }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ step: 'unreachable' })
      })

    // Cancel the request if the page closes or a new check starts first.
    return () => controller.abort()
  }, [attempt])

  function checkAgain() {
    setState({ step: 'checking' })
    setAttempt(attempt + 1)
  }

  return (
    <footer>
      <div role="status" aria-label="System status">
        <StatusMessage state={state} isOnline={is_online} />
      </div>
      <button type="button" onClick={checkAgain} disabled={state.step === 'checking'}>
        Check again
      </button>
      {is_online && <a href="#privacy">Privacy</a>}
      <a href="#licences">Open-source licences</a>
    </footer>
  )
}

function StatusMessage({ state, isOnline }: { state: State; isOnline: boolean }) {
  if (state.step === 'checking') return <p>Checking…</p>

  if (state.step === 'unreachable') {
    return (
      <p className="problem">
        {isOnline
          ? 'Episteme does not answer. Check your internet connection, then press “Check again”.'
          : 'Episteme has stopped. Start it again, then press “Check again”.'}
      </p>
    )
  }

  if (state.health.status === 'unhealthy') {
    return (
      <p className="problem">
        Episteme is running, but it cannot open its database, where your papers are.{' '}
        {isOnline ? 'Try again in a few minutes.' : 'The window that Episteme runs in shows the reason.'}
      </p>
    )
  }

  return <p className="good">Episteme is running.</p>
}
