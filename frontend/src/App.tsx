import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { CitedPapersPage } from './CitedPapersPage.tsx'
import { ComparePage } from './ComparePage.tsx'
import { ComparisonPage } from './ComparisonPage.tsx'
import { FreePdfPage } from './FreePdfPage.tsx'
import { GapsPage, GapTabs } from './GapsPage.tsx'
import { fetchHealth, type Health } from './health.ts'
import { useLibrary } from './library.ts'
import { LibraryPage } from './LibraryPage.tsx'
import { LibraryProvider } from './LibraryProvider.tsx'
import { Logo } from './Logo.tsx'
import { PaperPanel } from './PaperPanel.tsx'
import { PickedPapers } from './PickedPapers.tsx'
import { SearchPage } from './SearchPage.tsx'
import { TextPage } from './TextPage.tsx'
import { TrendReportPage } from './TrendReportPage.tsx'
import { TrendsPage } from './TrendsPage.tsx'

const MY_PAPERS = '#my-papers'
const PAPERS = '#papers'
const COMPARE = '#compare'
const GAPS = '#gaps'
const TRENDS = '#trends'

// What the browser tab and a screen reader call each page. The first page is "Find papers".
const NAMES: Record<string, string> = {
  [PAPERS]: 'Pick papers',
  [MY_PAPERS]: 'My papers',
  [COMPARE]: 'Compare papers',
  [GAPS]: 'Possible gaps',
  [TRENDS]: 'Trends',
  '#paper': 'One paper',
  '#text': 'Text of a PDF',
  '#free-pdf': 'Free PDF',
  '#cited-by': 'Papers it cites',
  '#comparison': 'One comparison',
}

// Where the user was in the long lists, so that Back returns to the same paper.
type Spot = { scroll: number; focus: Element | null }
const spots = new Map<string, Spot>()
const isLongList = (place: string) => ['', '#', PAPERS, MY_PAPERS].includes(place)

const PAPER = /^#paper\/(\d+)$/

/** Everything the page can be doing. Exactly one of these is true at any moment. */
type State = { step: 'checking' } | { step: 'answered'; health: Health } | { step: 'unreachable' }

export function App() {
  const [state, setState] = useState<State>({ step: 'checking' })
  const [attempt, setAttempt] = useState(1)
  const { place, under } = usePlace()
  const paper = place.match(PAPER)?.[1]
  // The page to draw. A paper opens in a panel on top of it, so the user keeps their place.
  const page = paper ? under : place
  const textOf = page.match(/^#text\/(\d+)$/)?.[1]
  const freePdfOf = page.match(/^#free-pdf\/(\d+)$/)?.[1]
  const citedBy = page.match(/^#cited-by\/(\d+)$/)?.[1]
  const comparison = page.match(/^#comparison\/(\d+)$/)?.[1]
  const gapsOf = page.match(/^#gaps\/(\d+)$/)?.[1]
  const isGaps = page === GAPS || Boolean(gapsOf)
  const trendReport = page.match(/^#trends\/(\d+)$/)?.[1]
  const isTrends = page === TRENDS || Boolean(trendReport)
  const isCompare = page === COMPARE || Boolean(citedBy ?? comparison)
  const isOther = page === MY_PAPERS || Boolean(textOf ?? freePdfOf)
  const isPapers = page === PAPERS
  const isQuestion = !isPapers && !isCompare && !isGaps && !isTrends && !isOther
  const step = isQuestion ? '#' : isCompare ? COMPARE : isGaps || isTrends ? GAPS : page

  const main = useRef<HTMLElement>(null)
  const pageName = isQuestion ? 'Find papers' : (NAMES[page.split('/')[0]] ?? '')
  useNewPage(main, page, paper ? NAMES['#paper'] : pageName)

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
      <LibraryProvider>
        {/* While a paper is open, only its panel can be used. */}
        <div inert={Boolean(paper)}>
          <Header step={step} />
          <main ref={main} tabIndex={-1} aria-label={pageName}>
            {/* Hidden, not removed, so the user's search is still there when they come back. */}
            <div hidden={!isQuestion && !isPapers}>
              <SearchPage isQuestion={!isPapers} />
            </div>
            {page === MY_PAPERS && <LibraryPage />}
            {page === COMPARE && <ComparePage />}
            {citedBy && <CitedPapersPage key={citedBy} paperId={Number(citedBy)} />}
            {comparison && <ComparisonPage key={comparison} id={Number(comparison)} />}
            {(isGaps || isTrends) && <GapTabs page={isGaps ? 'mine' : 'field'} />}
            {isGaps && <GapsPage key={gapsOf} id={gapsOf ? Number(gapsOf) : null} />}
            {page === TRENDS && <TrendsPage />}
            {trendReport && <TrendReportPage key={trendReport} id={Number(trendReport)} />}
            {freePdfOf && <FreePdfPage key={freePdfOf} paperId={Number(freePdfOf)} />}
            {textOf && <TextPage key={textOf} paperId={Number(textOf)} />}
          </main>
          {(isPapers || page === MY_PAPERS) && <PickedPapers />}
        </div>
        {paper && <PaperPanel key={paper} paperId={Number(paper)} closeTo={under || '#'} />}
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

const STEPS = [
  ['#', 'Question'],
  [PAPERS, 'Papers'],
  [COMPARE, 'Compare'],
  [GAPS, 'Gaps'],
]

/** The name of the app, the four steps from a question to a gap, and what the user keeps. */
function Header({ step }: { step: string }) {
  const picked = useLibrary().listed?.length ?? 0
  return (
    <header className="top">
      <h1>
        <a href="#">
          <Logo />
        </a>
      </h1>
      <nav className="steps" aria-label="Steps">
        <ol>
          {STEPS.map(([address, name], place) => (
            <li key={address}>
              <a href={address} aria-current={step === address ? 'page' : undefined}>
                <span className="step-number">{place + 1}</span>
                {name}
                {address === COMPARE && picked > 0 && ` (${picked})`}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <a
        className="button"
        href={MY_PAPERS}
        aria-current={step === MY_PAPERS ? 'page' : undefined}
      >
        My papers
      </a>
    </header>
  )
}

// The page that was open before a paper. After a reload in a paper, that is the first page.
let lastPage = ''

function readPlace(): string {
  const place = window.location.hash
  if (!PAPER.test(place)) lastPage = place
  return place
}

/**
 * The part of the address after #. It says which page to show, and makes the Back button work.
 * `under` is the page below an open paper.
 */
function usePlace(): { place: string; under: string } {
  const place = useSyncExternalStore(followPlace, readPlace)
  return { place, under: lastPage }
}

function followPlace(onChange: () => void) {
  function change(event: HashChangeEvent) {
    // The old page is still there at this moment.
    const old = new URL(event.oldURL || window.location.href).hash
    // A paper opens on top of the page, which then stays where it is.
    if (isLongList(old) && !PAPER.test(window.location.hash)) {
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
