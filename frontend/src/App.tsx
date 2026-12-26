import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { CitedPapersPage } from './CitedPapersPage.tsx'
import { ComparePage } from './ComparePage.tsx'
import { ComparisonPage } from './ComparisonPage.tsx'
import { FreePdfPage } from './FreePdfPage.tsx'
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

// What the browser tab and a screen reader call each page. The search is "Find papers".
const NAMES: Record<string, string> = {
  [MY_PAPERS]: 'My papers',
  [COMPARE]: 'Compare papers',
  [TRENDS]: 'Trends',
  '#paper': 'One paper',
  '#text': 'Text of a PDF',
  '#free-pdf': 'Free PDF',
  '#cited-by': 'Papers it cites',
  '#comparison': 'One comparison',
}

// Where the user was in the two long lists, so that Back returns to the same paper.
type Spot = { scroll: number; focus: Element | null }
const spots = new Map<string, Spot>()
const isLongList = (place: string) => place === '' || place === '#' || place === MY_PAPERS

/** Everything the page can be doing. Exactly one of these is true at any moment. */
type State = { step: 'checking' } | { step: 'answered'; health: Health } | { step: 'unreachable' }

export function App() {
  const [state, setState] = useState<State>({ step: 'checking' })
  const [attempt, setAttempt] = useState(1)
  const place = usePlace()
  const textOf = place.match(/^#text\/(\d+)$/)?.[1]
  const freePdfOf = place.match(/^#free-pdf\/(\d+)$/)?.[1]
  const profileOf = place.match(/^#paper\/(\d+)$/)?.[1]
  const citedBy = place.match(/^#cited-by\/(\d+)$/)?.[1]
  const comparison = place.match(/^#comparison\/(\d+)$/)?.[1]
  const isComparing = place === COMPARE || Boolean(citedBy ?? comparison)
  const trendReport = place.match(/^#trends\/(\d+)$/)?.[1]
  const isTrends = place === TRENDS || Boolean(trendReport)
  const showsSearch =
    place !== MY_PAPERS && !textOf && !freePdfOf && !profileOf && !isComparing && !isTrends
  const page = showsSearch ? 'search' : isComparing ? COMPARE : isTrends ? TRENDS : place

  const main = useRef<HTMLElement>(null)
  const name = showsSearch ? 'Find papers' : (NAMES[place.split('/')[0]] ?? '')
  useNewPage(main, place, name)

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
    <div className="app">
      <header>
        <h1>Episteme</h1>
        <p>Find and understand research papers in any field.</p>
      </header>
      <LibraryProvider>
        <Navigation page={page} />
        <main ref={main} tabIndex={-1} aria-label={name}>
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
          {freePdfOf && <FreePdfPage key={freePdfOf} paperId={Number(freePdfOf)} />}
          {textOf && <TextPage key={textOf} paperId={Number(textOf)} />}
        </main>
      </LibraryProvider>
      <footer>
        <div role="status" aria-label="System status">
          <StatusMessage state={state} />
        </div>
        <button type="button" onClick={checkAgain} disabled={state.step === 'checking'}>
          Check again
        </button>
      </footer>
    </div>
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
  return useSyncExternalStore(followPlace, () => window.location.hash)
}

function followPlace(onChange: () => void) {
  function change(event: HashChangeEvent) {
    // The old page is still there at this moment.
    const old = new URL(event.oldURL || window.location.href).hash
    if (isLongList(old)) {
      spots.set(old, { scroll: window.scrollY, focus: document.activeElement })
    }
    onChange()
  }
  window.addEventListener('hashchange', change)
  return () => window.removeEventListener('hashchange', change)
}

/**
 * Do what a browser does by itself when a website opens a new page: name the tab, go to the top
 * and tell a screen reader. Our pages are all one web page, so the browser does not notice.
 */
function useNewPage(main: RefObject<HTMLElement | null>, place: string, name: string) {
  const shown = useRef(place)

  useEffect(() => {
    document.title = `${name} · Episteme`
  }, [name])

  useLayoutEffect(() => {
    window.history.scrollRestoration = 'manual'
    if (shown.current === place) return
    shown.current = place
    const spot = isLongList(place) ? spots.get(place) : undefined
    window.scrollTo(0, spot?.scroll ?? 0)
    const link = spot?.focus
    const canReturn = link instanceof HTMLElement && main.current?.contains(link)
    ;(canReturn ? link : main.current)?.focus({ preventScroll: true })
  }, [main, place])
}

function StatusMessage({ state }: { state: State }) {
  if (state.step === 'checking') return <p>Checking…</p>

  if (state.step === 'unreachable') {
    return <p className="problem">Episteme has stopped. Start it again, then press “Check again”.</p>
  }

  if (state.health.status === 'unhealthy') {
    return (
      <p className="problem">
        Episteme is running, but it cannot open its database, where your papers are. The window that
        Episteme runs in shows the reason.
      </p>
    )
  }

  return <p className="good">Episteme is running.</p>
}
