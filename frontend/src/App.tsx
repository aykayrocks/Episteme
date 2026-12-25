import { useEffect, useState, useSyncExternalStore } from 'react'
import { CitedPapersPage } from './CitedPapersPage.tsx'
import { ComparePage } from './ComparePage.tsx'
import { ComparisonPage } from './ComparisonPage.tsx'
import { fetchHealth, type Health } from './health.ts'
import { useLibrary } from './library.ts'
import { LibraryPage } from './LibraryPage.tsx'
import { LibraryProvider } from './LibraryProvider.tsx'
import { PaperPage } from './PaperPage.tsx'
import { SearchPage } from './SearchPage.tsx'
import { TextPage } from './TextPage.tsx'
import { TrendReportPage } from './TrendReportPage.tsx'
import { TrendsPage } from './TrendsPage.tsx'

const MY_PAPERS = '#my-papers'
const COMPARE = '#compare'
const TRENDS = '#trends'

/** Everything the page can be doing. Exactly one of these is true at any moment. */
type State = { step: 'checking' } | { step: 'answered'; health: Health } | { step: 'unreachable' }

export function App() {
  const [state, setState] = useState<State>({ step: 'checking' })
  const [attempt, setAttempt] = useState(1)
  const place = usePlace()
  const textOf = place.match(/^#text\/(\d+)$/)?.[1]
  const profileOf = place.match(/^#paper\/(\d+)$/)?.[1]
  const citedBy = place.match(/^#cited-by\/(\d+)$/)?.[1]
  const comparison = place.match(/^#comparison\/(\d+)$/)?.[1]
  const isComparing = place === COMPARE || Boolean(citedBy ?? comparison)
  const trendReport = place.match(/^#trends\/(\d+)$/)?.[1]
  const isTrends = place === TRENDS || Boolean(trendReport)
  const showsSearch =
    place !== MY_PAPERS && !textOf && !profileOf && !isComparing && !isTrends
  const page = showsSearch ? 'search' : isComparing ? COMPARE : isTrends ? TRENDS : place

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
        <p>Find and understand research papers in any field.</p>
      </header>
      <LibraryProvider>
        <Navigation page={page} />
        {/* Hidden, not removed, so the user's search is still there when they come back. */}
        <div hidden={!showsSearch}>
          <SearchPage />
        </div>
        {place === MY_PAPERS && <LibraryPage />}
        {profileOf && <PaperPage key={profileOf} paperId={Number(profileOf)} />}
        {place === COMPARE && <ComparePage />}
        {citedBy && <CitedPapersPage key={citedBy} paperId={Number(citedBy)} />}
        {comparison && <ComparisonPage key={comparison} id={Number(comparison)} />}
        {place === TRENDS && <TrendsPage />}
        {trendReport && <TrendReportPage key={trendReport} id={Number(trendReport)} />}
        {textOf && <TextPage key={textOf} paperId={Number(textOf)} />}
      </LibraryProvider>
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

function Navigation({ page }: { page: string }) {
  const number = useLibrary().listed?.length ?? 0
  return (
    <nav>
      <a href="#" aria-current={page === 'search' ? 'page' : undefined}>
        Find papers
      </a>
      <a href={TRENDS} aria-current={page === TRENDS ? 'page' : undefined}>
        Trends
      </a>
      <a href={MY_PAPERS} aria-current={page === MY_PAPERS ? 'page' : undefined}>
        My papers
      </a>
      <a href={COMPARE} aria-current={page === COMPARE ? 'page' : undefined}>
        Compare{number > 0 && ` (${number})`}
      </a>
    </nav>
  )
}

/** The part of the address after #. It says which page to show, and makes the Back button work. */
function usePlace(): string {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('hashchange', onChange)
      return () => window.removeEventListener('hashchange', onChange)
    },
    () => window.location.hash,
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
