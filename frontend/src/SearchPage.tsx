import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  isKeySaved,
  Problem,
  searchAddress,
  searchPapers,
  uploadPdf,
  type Paper,
  type SearchForm,
  type UploadReply,
} from './api.ts'
import { MOST_PAPERS } from './comparisonList.ts'
import { KeyForm } from './KeyForm.tsx'
import { useLibrary } from './library.ts'
import { PaperCard } from './PaperCard.tsx'
import { SearchBy } from './SearchBy.tsx'
import { SearchFilters } from './SearchFilters.tsx'
import { EMPTY_FORM } from './searchForm.ts'
import { SearchPreview } from './SearchPreview.tsx'
import { UploadedPaper } from './UploadedPaper.tsx'
import { useKeepFocus } from './useKeepFocus.ts'

type Results = {
  form: SearchForm
  foundBy: 'words' | 'link'
  page: number
  total: number
  hasMore: boolean
  inAbstracts: boolean
  papers: Paper[]
}

const EXAMPLES = ['protein folding', 'air pollution prediction', 'sleep and memory']

// The address of the step that shows the papers. It must match App.tsx.
const RESULTS = '#papers'

/**
 * The first two steps: the question, and the papers that answer it. They are one component, so the
 * words and the papers stay when the user goes back and forth.
 */
export function SearchPage({ isQuestion = false }: { isQuestion?: boolean }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [results, setResults] = useState<Results | null>(null)
  const [upload, setUpload] = useState<UploadReply | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [busyWith, setBusyWith] = useState<'search' | 'upload' | null>(null)
  // null means that we do not know yet.
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [isKeyFormOpen, setIsKeyFormOpen] = useState(false)
  const library = useLibrary()
  const latest = useRef(0)
  // The last search, also while it is still running. null when the page shows something else.
  const asked = useRef<SearchForm | null>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const isBusy = busyWith !== null
  const hasSource = form.sources.length > 0
  useKeepFocus(isBusy)

  useEffect(() => {
    isKeySaved('openalex')
      .then(setHasKey)
      .catch(() => setHasKey(null))
  }, [])

  /** Do one thing at a time. If the user starts another, the answer to this one is ignored. */
  async function run<Reply>(
    kind: 'search' | 'upload',
    work: () => Promise<Reply>,
    show: (reply: Reply) => void,
  ) {
    // Asking anything in the first step leads to the second.
    if (isQuestion) window.location.hash = RESULTS
    const number = ++latest.current
    setBusyWith(kind)
    setProblem(null)
    try {
      const reply = await work()
      if (number === latest.current) show(reply)
    } catch (error) {
      if (number !== latest.current) return
      setProblem(error instanceof Problem ? error : new Problem('unknown', 'Something went wrong.'))
    } finally {
      if (number === latest.current) setBusyWith(null)
    }
  }

  function clearAnswers() {
    setResults(null)
    setUpload(null)
    asked.current = null
  }

  function search(wanted: SearchForm, page: number) {
    if (page === 1) clearAnswers()
    asked.current = wanted
    void run(
      'search',
      () => searchPapers(wanted, page),
      (reply) =>
        setResults((before) => ({
          form: wanted,
          foundBy: reply.found_by,
          page,
          total: reply.total,
          hasMore: reply.has_more,
          inAbstracts: reply.in_abstracts,
          papers: page === 1 || !before ? reply.papers : addNew(before.papers, reply.papers),
        })),
    )
  }

  function showUpload(reply: UploadReply) {
    setUpload(reply)
    void library.reload()
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    clearAnswers()
    void run('upload', () => uploadPdf(file, 'my_papers'), showUpload)
    // Without this, choosing the same file again would do nothing.
    event.target.value = ''
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (form.words.trim() && hasSource) search(form, 1)
  }

  function tryExample(words: string) {
    const example = { ...EMPTY_FORM, words }
    setForm(example)
    search(example, 1)
  }

  /**
   * Choosing from a list or ticking a box searches again, unless that would find the same papers.
   * Typing waits for the Search button.
   */
  function choose(changed: Partial<SearchForm>) {
    const wanted = { ...form, ...changed }
    setForm(wanted)
    if (!asked.current || !wanted.words.trim() || wanted.sources.length === 0) return
    if (searchAddress(wanted, 1) !== searchAddress(asked.current, 1)) search(wanted, 1)
  }

  function switchTo(by: SearchForm['by']) {
    const wanted = { ...(results?.form ?? form), sources: form.sources, by }
    setForm(wanted)
    if (wanted.words.trim()) search(wanted, 1)
  }

  // With no box ticked there is nothing to show. The papers come back when a box is ticked again.
  const shown = hasSource ? results : null
  // Someone who has a key already can only wait when the allowance is used up.
  const needsKey = problem?.code === 'key_refused' || (problem?.code === 'limit_reached' && !hasKey)
  // The other way to search may do better, or still work when this one does not.
  const canSwitch =
    shown?.foundBy === 'words' ||
    (form.by === 'meaning' && ['source_problem', 'not_in_demo'].includes(problem?.code ?? ''))
  const other = !isBusy && canSwitch ? (form.by === 'words' ? 'meaning' : 'words') : null
  // Searching works without a key, so we ask for one only when the free searches run out.
  const showKeyForm = isKeyFormOpen || needsKey

  return (
    <div className={isQuestion ? 'question-page' : 'search-page'}>
      <form role="search" onSubmit={submit}>
        <div className="search">
          {!isQuestion && <h2 className="page-title">Pick the papers that fit</h2>}
          <label htmlFor="words" className={isQuestion ? 'big-question' : 'for-screen-readers'}>
            What do you want to find out?
          </label>
          {isQuestion && (
            <p className="lead">
              Type a question. Episteme finds the papers, compares them, and shows where a research
              gap may be, with quotes as proof.
            </p>
          )}
          <div className="search-row">
            <input
              id="words"
              type="search"
              value={form.words}
              onChange={(event) => setForm({ ...form, words: event.target.value })}
              maxLength={2000}
              placeholder={
                form.by === 'meaning'
                  ? 'Describe it in your own words, or paste a paragraph'
                  : 'A topic, or a link to a paper'
              }
            />
            <button type="submit" className="primary" disabled={isBusy || !form.words.trim()}>
              {isQuestion ? 'Find papers' : 'Search'}
            </button>
          </div>
          <SearchBy value={form.by} onChoose={(by) => choose({ by })} />
        </div>
        {!isQuestion && (
          <SearchFilters
            form={form}
            onType={(changed) => setForm({ ...form, ...changed })}
            onChoose={choose}
          />
        )}
      </form>

      <div className="search-results">
        <p className="upload">
          {isQuestion && 'Already have a paper? Paste its link above, or '}
          <input
            ref={filePicker}
            type="file"
            accept="application/pdf,.pdf"
            aria-label="PDF file"
            hidden
            onChange={chooseFile}
          />
          <button
            type="button"
            className="link"
            disabled={isBusy}
            onClick={() => filePicker.current?.click()}
          >
            {isQuestion ? 'upload a PDF' : 'Upload a PDF'}
          </button>
        </p>

        {(isQuestion || (!results && !upload && !isBusy && !problem)) && (
          <p className="examples">
            Try{' '}
            {EXAMPLES.map((words) => (
              <button key={words} type="button" className="chip" onClick={() => tryExample(words)}>
                {words}
              </button>
            ))}
          </p>
        )}

        {!isQuestion && (
          <>
            <div role="status">
              {busyWith === 'search' && <p>Searching…</p>}
              {busyWith === 'upload' && <p>Reading your PDF…</p>}
              {problem && <p className="problem">{problem.message}</p>}
              {!hasSource && <p>No source is ticked. Tick at least one box under “Show papers from”.</p>}
              {shown && !isBusy && !problem && <Summary results={shown} />}
            </div>

            <p className="row other-ways">
              {other && (
                <button type="button" className="link" onClick={() => switchTo(other)}>
                  {other === 'meaning'
                    ? 'Not what you meant? Search by meaning instead'
                    : 'Search by words instead'}
                </button>
              )}
              {!showKeyForm && hasKey !== null && (
                <button type="button" className="link" onClick={() => setIsKeyFormOpen(true)}>
                  {hasKey ? 'Change OpenAlex key' : 'Want more searches? Add a free key'}
                </button>
              )}
            </p>

            {showKeyForm && (
              <KeyForm
                service="openalex"
                takesFocus
                onSaved={() => {
                  setHasKey(true)
                  setProblem(null)
                  setIsKeyFormOpen(false)
                }}
              />
            )}

            {upload && <UploadedPaper key={upload.paper.id} upload={upload} onChanged={showUpload} />}

            {shown && shown.papers.length > 0 && (
              <>
                <p className="facts">
                  Tick 2 to {MOST_PAPERS} papers to compare them. Click a title to understand that paper.
                </p>
                <ol className="papers">
                  {shown.papers.map((paper) => (
                    <li key={paper.id}>
                      <PaperCard paper={paper} />
                    </li>
                  ))}
                </ol>
                {shown.hasMore && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => search(shown.form, shown.page + 1)}
                  >
                    Show more
                  </button>
                )}
                <p className="source">
                  Paper details come from <a href="https://openalex.org">OpenAlex</a>. Some abstracts come
                  from <a href="https://europepmc.org">Europe PMC</a>, and some full papers from{' '}
                  <a href="https://pmc.ncbi.nlm.nih.gov">PubMed Central</a> at the U.S. National Library of
                  Medicine.
                </p>
              </>
            )}
          </>
        )}
      </div>
      {isQuestion && <SearchPreview />}
    </div>
  )
}

function Summary({ results }: { results: Results }) {
  if (results.total === 0) return <p>No papers found. Try fewer words or fewer filters.</p>
  if (results.foundBy === 'link') return <p>This is the paper your link points to.</p>
  if (results.form.by === 'meaning') {
    return (
      <p>
        These are the papers closest in meaning to your search, whatever words they use. Showing{' '}
        {results.papers.length} of {results.total}. This search finds at most 50. For a longer list,
        search by words.
      </p>
    )
  }
  return (
    <p>
      {results.total.toLocaleString('en')} papers found for “{results.form.words.trim()}”. Showing
      {results.form.sort === 'best' ? ' the best' : ' the first'} {results.papers.length}.
      {results.form.sort !== 'best' &&
        (results.inAbstracts
          ? ' Few titles have all your words, so these papers have them in the title or abstract.'
          : ' In this order, all your words must be in the title.')}
    </p>
  )
}

function addNew(shown: Paper[], next: Paper[]): Paper[] {
  const ids = new Set(shown.map((paper) => paper.id))
  return [...shown, ...next.filter((paper) => !ids.has(paper.id))]
}
