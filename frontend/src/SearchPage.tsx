import { useEffect, useRef, useState, type FormEvent } from 'react'
import { hasOpenAlexKey, Problem, searchPapers, type Paper, type SearchForm } from './api.ts'
import { KeyForm } from './KeyForm.tsx'
import { PaperCard } from './PaperCard.tsx'

type Results = {
  form: SearchForm
  foundBy: 'words' | 'link'
  page: number
  total: number
  hasMore: boolean
  papers: Paper[]
}

const EMPTY_FORM: SearchForm = { words: '', author: '', yearFrom: '', yearTo: '' }
const EXAMPLES = ['protein folding', 'air pollution prediction', 'sleep and memory']

export function SearchPage() {
  const [form, setForm] = useState(EMPTY_FORM)
  const [results, setResults] = useState<Results | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  // null means that we do not know yet.
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [isKeyFormOpen, setIsKeyFormOpen] = useState(false)
  const latest = useRef(0)

  useEffect(() => {
    hasOpenAlexKey()
      .then(setHasKey)
      .catch(() => setHasKey(null))
  }, [])

  async function run(wanted: SearchForm, page: number) {
    // If the user starts another search, the answer to this one must not replace it.
    const number = ++latest.current
    setIsSearching(true)
    setProblem(null)
    if (page === 1) setResults(null)
    try {
      const reply = await searchPapers(wanted, page)
      if (number !== latest.current) return
      setResults((before) => ({
        form: wanted,
        foundBy: reply.found_by,
        page,
        total: reply.total,
        hasMore: reply.has_more,
        papers: page === 1 || !before ? reply.papers : addNew(before.papers, reply.papers),
      }))
    } catch (error) {
      if (number !== latest.current) return
      setProblem(error instanceof Problem ? error : new Problem('unknown', 'Something went wrong.'))
    } finally {
      if (number === latest.current) setIsSearching(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (form.words.trim()) void run(form, 1)
  }

  function tryExample(words: string) {
    const example = { ...EMPTY_FORM, words }
    setForm(example)
    void run(example, 1)
  }

  const change = (field: keyof SearchForm) => (event: { target: { value: string } }) =>
    setForm({ ...form, [field]: event.target.value })

  const needsKey = problem?.code === 'key_refused' || problem?.code === 'limit_reached'
  // Searching works without a key, so we ask for one only when the free searches run out.
  const showKeyForm = isKeyFormOpen || needsKey

  return (
    <>
      <form className="search" role="search" onSubmit={submit}>
        <label htmlFor="words">What do you want to explore?</label>
        <div className="search-row">
          <input
            id="words"
            type="search"
            value={form.words}
            onChange={change('words')}
            maxLength={2000}
            placeholder="A topic, or a link to a paper"
          />
          <button type="submit" className="primary" disabled={isSearching || !form.words.trim()}>
            Search
          </button>
        </div>
        <div className="filters">
          <label>
            From year
            <input
              type="number"
              min="1000"
              max="2999"
              value={form.yearFrom}
              onChange={change('yearFrom')}
            />
          </label>
          <label>
            To year
            <input
              type="number"
              min="1000"
              max="2999"
              value={form.yearTo}
              onChange={change('yearTo')}
            />
          </label>
          <label>
            Author
            <input type="text" maxLength={100} value={form.author} onChange={change('author')} />
          </label>
        </div>
      </form>

      <div role="status">
        {isSearching && <p>Searching…</p>}
        {problem && <p className="problem">{problem.message}</p>}
        {results && !isSearching && !problem && <Summary results={results} />}
      </div>

      {showKeyForm ? (
        <KeyForm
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

      {!results && !isSearching && !problem && (
        <p className="examples">
          Try{' '}
          {EXAMPLES.map((words) => (
            <button key={words} type="button" className="chip" onClick={() => tryExample(words)}>
              {words}
            </button>
          ))}
        </p>
      )}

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
              disabled={isSearching}
              onClick={() => void run(results.form, results.page + 1)}
            >
              Show more
            </button>
          )}
          <p className="source">
            Paper details come from <a href="https://openalex.org">OpenAlex</a>.
          </p>
        </>
      )}
    </>
  )
}

function Summary({ results }: { results: Results }) {
  if (results.total === 0) return <p>No papers found. Try fewer or simpler words.</p>
  if (results.foundBy === 'link') return <p>This is the paper your link points to.</p>
  return (
    <p>
      {results.total.toLocaleString('en')} papers found for “{results.form.words.trim()}”. Showing
      the best {results.papers.length}.
    </p>
  )
}

function addNew(shown: Paper[], next: Paper[]): Paper[] {
  const ids = new Set(shown.map((paper) => paper.id))
  return [...shown, ...next.filter((paper) => !ids.has(paper.id))]
}
