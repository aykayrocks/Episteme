import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  isKeySaved,
  Problem,
  searchPapers,
  uploadPdf,
  type Paper,
  type SearchForm,
  type UploadReply,
} from './api.ts'
import { KeyForm } from './KeyForm.tsx'
import { useLibrary } from './library.ts'
import { PaperCard } from './PaperCard.tsx'
import { SearchFilters } from './SearchFilters.tsx'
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

const EMPTY_FORM: SearchForm = {
  words: '',
  by: 'words',
  author: '',
  yearFrom: '',
  yearTo: '',
  sort: 'best',
  kind: '',
  field: '',
  hasPdf: false,
  hasAbstract: false,
}
const EXAMPLES = ['protein folding', 'air pollution prediction', 'sleep and memory']

export function SearchPage() {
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
  const searchBox = useRef<HTMLInputElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const isBusy = busyWith !== null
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
  }

  function search(wanted: SearchForm, page: number) {
    if (page === 1) clearAnswers()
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
    if (form.words.trim()) search(form, 1)
  }

  function tryExample(words: string) {
    const example = { ...EMPTY_FORM, words }
    setForm(example)
    search(example, 1)
  }

  /** Choosing from a list or ticking a box searches again. Typing waits for the Search button. */
  function choose(changed: Partial<SearchForm>) {
    const wanted = { ...form, ...changed }
    setForm(wanted)
    if (results && wanted.words.trim()) search(wanted, 1)
  }

  function switchTo(by: SearchForm['by']) {
    const wanted = { ...(results?.form ?? form), by }
    setForm(wanted)
    if (wanted.words.trim()) search(wanted, 1)
    // We search with the same words at once. The next thing to type is a better description.
    if (by === 'meaning') {
      searchBox.current?.focus()
      searchBox.current?.select()
    }
  }

  // Someone who has a key already can only wait when the allowance is used up.
  const needsKey = problem?.code === 'key_refused' || (problem?.code === 'limit_reached' && !hasKey)
  // The other way to search may do better, or still work when this one does not.
  const canSwitch =
    results?.foundBy === 'words' ||
    (form.by === 'meaning' && ['source_problem', 'not_in_demo'].includes(problem?.code ?? ''))
  const other = !isBusy && canSwitch ? (form.by === 'words' ? 'meaning' : 'words') : null
  // Searching works without a key, so we ask for one only when the free searches run out.
  const showKeyForm = isKeyFormOpen || needsKey

  return (
    <div className="search-page">
      <form role="search" onSubmit={submit}>
        <div className="search">
          <label htmlFor="words">What do you want to explore?</label>
          <div className="search-row">
            <input
              ref={searchBox}
              id="words"
              type="search"
              value={form.words}
              onChange={(event) => setForm({ ...form, words: event.target.value })}
              maxLength={2000}
              placeholder={
                form.by === 'meaning'
                  ? 'A question, an idea or a whole paragraph'
                  : 'A topic, or a link to a paper'
              }
            />
            <button type="submit" className="primary" disabled={isBusy || !form.words.trim()}>
              Search
            </button>
          </div>
          <fieldset className="search-by" aria-label="How to search">
            <label>
              <input
                type="radio"
                name="by"
                checked={form.by === 'words'}
                onChange={() => choose({ by: 'words' })}
              />
              <span>
                Find these words <small>Example: sleep memory students</small>
              </span>
            </label>
            <label>
              <input
                type="radio"
                name="by"
                checked={form.by === 'meaning'}
                onChange={() => choose({ by: 'meaning' })}
              />
              <span>
                Describe it in your own words{' '}
                <small>Example: does lack of sleep make students forget things?</small>
              </span>
            </label>
          </fieldset>
        </div>
        <SearchFilters
          form={form}
          onType={(changed) => setForm({ ...form, ...changed })}
          onChoose={choose}
        />
      </form>

      <div className="search-results">
        <p className="upload">
          <input
            ref={filePicker}
            type="file"
            accept="application/pdf,.pdf"
            aria-label="PDF file"
            hidden
            onChange={chooseFile}
          />
          <button type="button" disabled={isBusy} onClick={() => filePicker.current?.click()}>
            Upload a PDF
          </button>
        </p>

        <div role="status">
          {busyWith === 'search' && <p>Searching…</p>}
          {busyWith === 'upload' && <p>Reading your PDF…</p>}
          {problem && <p className="problem">{problem.message}</p>}
          {results && !isBusy && !problem && <Summary results={results} />}
        </div>

        {other && (
          <p>
            <button type="button" className="link" onClick={() => switchTo(other)}>
              {other === 'meaning'
                ? 'Didn’t find it? Describe it in your own words'
                : 'Find these words instead'}
            </button>
          </p>
        )}

        {showKeyForm ? (
          <KeyForm
            service="openalex"
            takesFocus
            onSaved={() => {
              setHasKey(true)
              setProblem(null)
              setIsKeyFormOpen(false)
            }}
          />
        ) : (
          hasKey !== null && (
            <button type="button" className="link" onClick={() => setIsKeyFormOpen(true)}>
              {hasKey ? 'Change OpenAlex key' : 'Want more searches? Add a free key'}
            </button>
          )
        )}

        {!results && !upload && !isBusy && !problem && (
          <p className="examples">
            Try{' '}
            {EXAMPLES.map((words) => (
              <button key={words} type="button" className="chip" onClick={() => tryExample(words)}>
                {words}
              </button>
            ))}
          </p>
        )}

        {upload && <UploadedPaper key={upload.paper.id} upload={upload} onChanged={showUpload} />}

        {results && results.papers.length > 0 && (
          <>
            <ol className="papers">
              {results.papers.map((paper) => (
                <li key={paper.id}>
                  <PaperCard paper={paper} />
                </li>
              ))}
            </ol>
            {results.hasMore && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => search(results.form, results.page + 1)}
              >
                Show more
              </button>
            )}
            <p className="source">
              Paper details come from <a href="https://openalex.org">OpenAlex</a>. Some full papers come
              from <a href="https://pmc.ncbi.nlm.nih.gov">PubMed Central</a> at the U.S. National Library
              of Medicine.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function Summary({ results }: { results: Results }) {
  if (results.total === 0) return <p>No papers found. Try fewer words or fewer filters.</p>
  if (results.foundBy === 'link') return <p>This is the paper your link points to.</p>
  if (results.form.by === 'meaning') {
    return (
      <p>
        These papers are the closest to what you described, even if they use other words. Showing{' '}
        {results.papers.length} of {results.total}. This kind of search finds at most 50 papers.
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
