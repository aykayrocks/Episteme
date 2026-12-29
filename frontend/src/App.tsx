import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type Ref,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { isVisitor, loadAccount, useAccount } from './account.ts'
import { Background } from './Background.tsx'
import { CitedPapersPage } from './CitedPapersPage.tsx'
import { ComparePage } from './ComparePage.tsx'
import { ComparisonPage } from './ComparisonPage.tsx'
import { FreePdfPage } from './FreePdfPage.tsx'
import { GapsPage, GapTabs } from './GapsPage.tsx'
import { HistoryPage } from './History.tsx'
import { Icon, MENU } from './Icon.tsx'
import { useLibrary } from './library.ts'
import { choose } from './libraryChoices.ts'
import { LibraryPage } from './LibraryPage.tsx'
import { LibraryProvider } from './LibraryProvider.tsx'
import { LicencesPage } from './LicencesPage.tsx'
import { Logo } from './Logo.tsx'
import { News } from './News.tsx'
import { PaperPanel } from './PaperPanel.tsx'
import { PdfPage } from './PdfPage.tsx'
import { PickedPapers } from './PickedPapers.tsx'
import { PrivacyPage } from './PrivacyPage.tsx'
import { Questions } from './Questions.tsx'
import { SearchPage } from './SearchPage.tsx'
import { SettingsPage } from './SettingsPage.tsx'
import { Sidebar } from './Sidebar.tsx'
import { SignInPage } from './SignInPage.tsx'
import { SystemStatus } from './SystemStatus.tsx'
import { TextPage } from './TextPage.tsx'
import { TrendReportPage } from './TrendReportPage.tsx'
import { TrendsPage } from './TrendsPage.tsx'

const MY_PAPERS = '#my-papers'
const QUESTION = '#question'
const COMPARE = '#compare'
const HISTORY = '#history'
const GAPS = '#gaps'
const TRENDS = '#trends'
const SETTINGS = '#settings'
const LICENCES = '#licences'
const PRIVACY = '#privacy'
const SIGN_IN = '#sign-in'
const SIGN_UP = '#sign-up'

// Below this width the sidebar lies over the page. It must match index.css.
const SMALL = '(max-width: 55rem)'

// What the browser tab and a screen reader call each page. The first page is "Home".
const NAMES: Record<string, string> = {
  [QUESTION]: 'Question',
  [MY_PAPERS]: 'My papers',
  [COMPARE]: 'Compare papers',
  [HISTORY]: 'History',
  [GAPS]: 'Research Gaps',
  [TRENDS]: 'Trends',
  [SETTINGS]: 'Settings',
  [PRIVACY]: 'Privacy',
  [LICENCES]: 'Open-source licences',
  [SIGN_IN]: 'Sign in',
  [SIGN_UP]: 'Create an account',
  '#paper': 'One paper',
  '#text': 'Text of a PDF',
  '#pdf': 'Your PDF',
  '#free-pdf': 'Free PDF',
  '#cited-by': 'Papers it cites',
  '#comparison': 'One comparison',
}

// Where the user was in the long lists, so that Back returns to the same paper.
type Spot = { scroll: number; focus: Element | null }
const spots = new Map<string, Spot>()
const isLongList = (place: string) => ['', '#', QUESTION, MY_PAPERS].includes(place)

const PAPER = /^#paper\/(\d+)$/

export function App() {
  const { place, under } = usePlace()
  const paper = place.match(PAPER)?.[1]
  // The page to draw. A paper opens in a panel on top of it, so the user keeps their place.
  const fullPage = paper ? under : place
  // After signing in, or not, these addresses end with what happened, such as #sign-in/failed.
  const [, noticePage, notice] = fullPage.match(/^(#sign-in|#settings)\/([a-z-]+)$/) ?? []
  const page = noticePage ?? fullPage
  const textOf = page.match(/^#text\/(\d+)$/)?.[1]
  const [, pdfOf, pdfPage] = page.match(/^#pdf\/(\d+)(?:\/(\d+))?$/) ?? []
  const freePdfOf = page.match(/^#free-pdf\/(\d+)$/)?.[1]
  const citedBy = page.match(/^#cited-by\/(\d+)$/)?.[1]
  const comparison = page.match(/^#comparison\/(\d+)$/)?.[1]
  const gapsOf = page.match(/^#gaps\/(\d+)$/)?.[1]
  const isGaps = page === GAPS || Boolean(gapsOf)
  const trendReport = page.match(/^#trends\/(\d+)$/)?.[1]
  const isTrends = page === TRENDS || Boolean(trendReport)
  const isCompare = page === COMPARE || page === HISTORY || Boolean(citedBy ?? comparison)
  const isSignIn = page === SIGN_IN || page === SIGN_UP
  const isOther = page === MY_PAPERS || page === SETTINGS || isSignIn || Boolean(textOf ?? freePdfOf ?? pdfOf)
  const isQuestion = page === QUESTION
  const isHome = !isQuestion && !isCompare && !isGaps && !isTrends && !isOther && page !== LICENCES && page !== PRIVACY
  const step = isHome ? '#' : isCompare ? COMPARE : isGaps || isTrends ? GAPS : isSignIn ? SIGN_IN : page

  const isStranger = isVisitor(useAccount())
  useEffect(() => void loadAccount(), [])

  const sidebar = useSidebar()
  const main = useRef<HTMLElement>(null)
  const pageName = isHome ? 'Home' : (NAMES[page.split('/')[0]] ?? '')
  // Another comparison on the Gaps page is a choice in a menu, which must keep the focus.
  useNewPage(main, isGaps ? GAPS : page, paper ? NAMES['#paper'] : pageName)

  return (
    <LibraryProvider>
      <Background />
      {/* While a paper is open, only its panel can be used. */}
      <div
        className="frame"
        data-sidebar={sidebar.isOpen ? 'open' : 'closed'}
        inert={Boolean(paper)}
        onKeyDown={sidebar.press}
      >
        <Sidebar
          page={step}
          closer={sidebar.closer}
          onClose={sidebar.close}
          onChosen={sidebar.leave}
        />
        {sidebar.isOnTop && <div className="veil" onClick={sidebar.close} />}
        <div className="app" inert={sidebar.isOnTop}>
          <Header
            step={step}
            isSidebarOpen={sidebar.isOpen}
            opener={sidebar.opener}
            onOpen={sidebar.open}
          />
          <main ref={main} tabIndex={-1} aria-label={pageName}>
            {/* Hidden, not removed, so the user's search is still there when they come back. */}
            <div hidden={!isHome && !isQuestion}>
              <SearchPage isHome={!isQuestion} />
            </div>
            {page === MY_PAPERS && (isStranger ? <SignInPage isNew /> : <LibraryPage />)}
            {isSignIn && <SignInPage key={page} isNew={page === SIGN_UP} news={notice} />}
            {page === SETTINGS && <SettingsPage news={notice} />}
            {page === PRIVACY && <PrivacyPage />}
            {page === LICENCES && <LicencesPage />}
            {page === COMPARE && <ComparePage />}
            {page === HISTORY && <HistoryPage />}
            {citedBy && <CitedPapersPage key={citedBy} paperId={Number(citedBy)} />}
            {comparison && <ComparisonPage key={comparison} id={Number(comparison)} />}
            {(isGaps || page === TRENDS) && <GapTabs page={isGaps ? 'mine' : 'field'} />}
            {isGaps && <GapsPage id={gapsOf ? Number(gapsOf) : null} />}
            {page === TRENDS && <TrendsPage />}
            {trendReport && <TrendReportPage key={trendReport} id={Number(trendReport)} />}
            {freePdfOf && <FreePdfPage key={freePdfOf} paperId={Number(freePdfOf)} />}
            {pdfOf && (
              <PdfPage key={page} paperId={Number(pdfOf)} page={pdfPage ? Number(pdfPage) : undefined} />
            )}
            {textOf && <TextPage key={textOf} paperId={Number(textOf)} />}
          </main>
          {(isQuestion || page === MY_PAPERS) && <PickedPapers />}
          <SystemStatus />
        </div>
      </div>
      {paper && <PaperPanel key={paper} paperId={Number(paper)} closeTo={under || '#'} />}
      <Questions />
      <News />
    </LibraryProvider>
  )
}

const STEPS = [
  [QUESTION, 'Question'],
  [COMPARE, 'Compare'],
  [GAPS, 'Gaps'],
  [MY_PAPERS, 'My papers'],
]

type HeaderProps = {
  step: string
  isSidebarOpen: boolean
  opener: Ref<HTMLButtonElement>
  onOpen: () => void
}

/**
 * The steps from a question to a gap, what the user kept, and the way to a closed sidebar.
 * A phone has no room for the steps, so index.css hides them there. The sidebar has them too.
 */
function Header({ step, isSidebarOpen, opener, onOpen }: HeaderProps) {
  const picked = useLibrary().listed?.length ?? 0
  return (
    <header className="top">
      <h1 className="for-screen-readers">Episteme</h1>
      <button
        ref={opener}
        type="button"
        className="menu"
        aria-expanded={isSidebarOpen}
        aria-controls="sidebar"
        onClick={onOpen}
      >
        <Icon shape={MENU} />
        Menu
      </button>
      <a className="brand" href="#" aria-label="Episteme, home">
        <Logo />
      </a>
      <nav className="steps" aria-label="Steps">
        <ol>
          {STEPS.map(([address, name]) => (
            <li key={address}>
              <a
                href={address}
                aria-current={step === address ? 'page' : undefined}
                // It opens everything, also from inside one list.
                onClick={address === MY_PAPERS ? () => choose({ view: 'all' }) : undefined}
              >
                {name}
                {address === COMPARE && picked > 0 && ` (${picked})`}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </header>
  )
}

/**
 * The sidebar is closed until the user opens it. On a laptop it then stays open beside the page. On a
 * phone it lies over the page, until the user chooses something.
 */
function useSidebar() {
  const isSmall = useSyncExternalStore(followSize, () => window.matchMedia(SMALL).matches)
  const [isBeside, setIsBeside] = useState(false)
  const [isOver, setIsOver] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const closer = useRef<HTMLButtonElement>(null)
  const isOpen = isSmall ? isOver : isBeside
  const isOnTop = isSmall && isOver

  // The button that was pressed is gone, so the focus goes to the one that undoes it.
  function change(willBeOpen: boolean) {
    flushSync(() => (isSmall ? setIsOver(willBeOpen) : setIsBeside(willBeOpen)))
    ;(willBeOpen ? closer : opener).current?.focus()
  }

  return {
    isOpen,
    isOnTop,
    opener,
    closer,
    open: () => change(true),
    close: () => change(false),
    /** The user chose something in the sidebar. */
    leave: () => isOnTop && change(false),
    press: (event: KeyboardEvent) => event.key === 'Escape' && isOnTop && change(false),
  }
}

function followSize(onChange: () => void) {
  const size = window.matchMedia(SMALL)
  size.addEventListener('change', onChange)
  return () => size.removeEventListener('change', onChange)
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
