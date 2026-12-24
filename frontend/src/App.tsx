import { useEffect, useState } from 'react'
import { fetchHealth, type Health } from './health.ts'
import { SearchPage } from './SearchPage.tsx'

/** Everything the page can be doing. Exactly one of these is true at any moment. */
type State =
  | { step: 'checking' }
  | { step: 'answered'; health: Health }
  | { step: 'unreachable' }

export function App() {
  const [state, setState] = useState<State>({ step: 'checking' })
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
    <main>
      <header>
        <h1>Episteme</h1>
        <p>Find research papers in any field.</p>
      </header>
      <SearchPage />
      <footer>
        <div role="status" aria-label="System status">
          <StatusMessage state={state} />
        </div>
        <button type="button" onClick={checkAgain} disabled={state.step === 'checking'}>
          Check again
        </button>
      </footer>
    </main>
  )
}

function StatusMessage({ state }: { state: State }) {
  if (state.step === 'checking') return <p>Checking…</p>

  if (state.step === 'unreachable') {
    return <p className="problem">Cannot reach the backend. Is it running?</p>
  }

  if (state.health.status === 'unhealthy') {
    return (
      <p className="problem">
        The backend is running, but it cannot read the database. The terminal shows the reason.
      </p>
    )
  }

  return (
    <p className="good">
      Backend running. Database healthy (structure version {state.health.schema_version}).
    </p>
  )
}
