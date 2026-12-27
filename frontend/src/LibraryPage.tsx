import { useEffect, useState, type FormEvent } from 'react'
import { changeCollection, deleteCollection, Problem, type Collection, type Paper } from './api.ts'
import { AnswerText } from './AnswerText.tsx'
import { Citations } from './Citations.tsx'
import { listTags, useLibrary } from './library.ts'
import {
  AT_ONCE,
  findPapers,
  remembered,
  type Choices,
  type Order,
  type View,
} from './libraryChoices.ts'
import { PaperCard } from './PaperCard.tsx'
import { SavedGaps } from './SavedGaps.tsx'

export function LibraryPage() {
  const { papers, collections, problem, reload } = useLibrary()
  const [choices, setChoices] = useState(remembered.choices)
  const [isCiting, setIsCiting] = useState(false)
  const { order, words, most } = choices

  /** Another choice gives another list, which starts short again. */
  function choose(change: Partial<Choices>) {
    remembered.choices = { ...choices, most: AT_ONCE, ...change }
    setChoices(remembered.choices)
  }

  // The backend may have started after the page did.
  useEffect(() => {
    void reload()
  }, [reload])

  if (problem) {
    return (
      <>
        <p className="problem">{problem}</p>
        <button type="button" onClick={() => void reload()}>
          Try again
        </button>
      </>
    )
  }
  if (!papers) return <p role="status">Loading…</p>

  // The chosen collection may have been deleted.
  const collection = collections.find((one) => one.id === choices.view)
  const view = typeof choices.view === 'number' && !collection ? 'all' : choices.view
  // The last paper with the chosen tag may have lost it.
  const tags = listTags(papers)
  const tag = tags.includes(choices.tag) ? choices.tag : ''
  const inView = papers.filter(
    (paper) => belongs(paper, view) && (!tag || paper.tags.includes(tag)),
  )
  const isSearching = words.trim() !== ''
  const shown = sortPapers(findPapers(inView, words), order, view)
  const views: { view: View; name: string }[] = [
    { view: 'all', name: 'All papers' },
    { view: 'reading', name: 'Reading list' },
    { view: 'finished', name: 'Finished' },
    { view: 'pdfs', name: 'Your PDFs' },
    { view: 'methods', name: 'Saved methodologies' },
    ...collections.map((one) => ({ view: one.id, name: one.name })),
  ]

  const shelf = (
    <>
      {papers.length > 0 && (
        <div className="find" role="search">
          <label htmlFor="find">Find in My papers</label>
          <input
            id="find"
            type="search"
            value={words}
            maxLength={200}
            placeholder="A title, author, tag or word from your note"
            onChange={(event) => {
              choose({ words: event.target.value })
              // The citations would be made again after every letter.
              setIsCiting(false)
            }}
          />
        </div>
      )}
      {collection && <CollectionHeader key={collection.id} collection={collection} />}

      <div className="filters">
        {shown.length > 1 && (
          <label>
            Sort by
            <select value={order} onChange={(event) => choose({ order: event.target.value as Order })}>
              <option value="saved">{nameUsualOrder(view)}</option>
              <option value="newest">Newest</option>
              <option value="cited">Most cited</option>
              <option value="title">Title</option>
            </select>
          </label>
        )}
        {tags.length > 0 && (
          <label>
            Tag
            <select value={tag} onChange={(event) => choose({ tag: event.target.value })}>
              <option value="">All</option>
              {tags.map((one) => (
                <option key={one}>{one}</option>
              ))}
            </select>
          </label>
        )}
        {shown.length > 0 && (
          <button
            type="button"
            className="small"
            aria-expanded={isCiting}
            onClick={() => setIsCiting(!isCiting)}
          >
            Export citations ({shown.length})
          </button>
        )}
      </div>
      {isCiting && shown.length > 0 && <Citations paperIds={shown.map((paper) => paper.id)} />}

      <p role="status" className="facts">
        {isSearching && inView.length > 0 && `Found ${shown.length} of ${inView.length} papers here.`}
      </p>
      {shown.length === 0 && isSearching && inView.length > 0 ? (
        <p>
          No paper here has all of these words in its title, authors, tags or your note.{' '}
          <button type="button" className="link" onClick={() => choose({ words: '' })}>
            Clear the search
          </button>
        </p>
      ) : shown.length === 0 ? (
        <p>{tag ? `No paper here has the tag “${tag}”.` : explainEmpty(view)}</p>
      ) : (
        <ol className="papers">
          {shown.slice(0, most).map((paper) => (
            <li key={paper.id}>
              <PaperCard paper={paper} showsActions />
              {view === 'methods' && paper.saved_method && (
                <div className="choices">
                  <AnswerText answer={paper.saved_method} paper={paper} />
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {shown.length > most && (
        <div className="row actions">
          <button type="button" onClick={() => choose({ most: most + AT_ONCE })}>
            Show {Math.min(AT_ONCE, shown.length - most)} more
          </button>
          <button type="button" className="link" onClick={() => choose({ most: shown.length })}>
            Show all {shown.length}
          </button>
        </div>
      )}
    </>
  )

  return (
    <>
      <h2 className="page-title">My papers</h2>
      <div className="library">
        <div className="shelves" role="group" aria-label="Which papers to show">
          {views.map((one) => (
            <button
              key={one.view}
              type="button"
              aria-pressed={one.view === view}
              onClick={() => choose({ view: one.view })}
            >
              {one.name} ({papers.filter((paper) => belongs(paper, one.view)).length})
            </button>
          ))}
          <button type="button" aria-pressed={view === 'gaps'} onClick={() => choose({ view: 'gaps' })}>
            Saved gaps
          </button>
        </div>
        {view === 'gaps' ? <SavedGaps /> : <div>{shelf}</div>}
      </div>
    </>
  )
}

function nameUsualOrder(view: View): string {
  if (view === 'reading') return 'What to read next'
  return view === 'finished' ? 'Last finished' : 'Last saved'
}

/** The backend already sends the last saved paper first. A paper without a year goes last. */
function sortPapers(papers: Paper[], order: Order, view: View): Paper[] {
  if (order === 'saved') {
    if (view === 'finished') return papers.toSorted((a, b) => compareDates(b, a))
    if (view !== 'reading') return papers
    // What the user is reading now, then what has waited longest.
    const rank = (paper: Paper) => (paper.reading_status === 'reading' ? 0 : 1)
    return papers.toSorted((a, b) => rank(a) - rank(b) || compareDates(a, b))
  }
  return papers.toSorted((a, b) => {
    if (order === 'title') return a.title.localeCompare(b.title)
    if (order === 'newest') return (b.year ?? 0) - (a.year ?? 0)
    return (b.cited_by_count ?? -1) - (a.cited_by_count ?? -1)
  })
}

function compareDates(a: Paper, b: Paper): number {
  return Date.parse(a.reading_since ?? '') - Date.parse(b.reading_since ?? '')
}

function belongs(paper: Paper, view: View): boolean {
  if (view === 'all') return true
  if (view === 'reading') return ['to_read', 'reading'].includes(paper.reading_status ?? '')
  if (view === 'finished') return paper.reading_status === 'finished'
  if (view === 'pdfs') return paper.full_text === 'yours'
  if (view === 'methods') return paper.saved_method !== null
  if (view === 'gaps') return false
  return paper.collection_ids.includes(view)
}

function explainEmpty(view: View): string {
  if (view === 'all') return 'Nothing here yet. Find a paper and press Save, or upload a PDF.'
  if (view === 'reading') {
    return 'Your reading list is empty. Under a saved paper, set Reading to “To read”.'
  }
  if (view === 'finished') return 'You have not finished a paper yet.'
  if (view === 'pdfs') return 'You have not uploaded a PDF yet.'
  if (view === 'methods') return 'Open the profile of a paper to save its methodology here.'
  return 'This collection is empty. Press Collections under a paper to add it.'
}

function CollectionHeader({ collection }: { collection: Collection }) {
  const { reload } = useLibrary()
  const [isEditing, setIsEditing] = useState(false)
  const [name, setName] = useState(collection.name)
  const [description, setDescription] = useState(collection.description ?? '')
  const [message, setMessage] = useState('')

  async function run(work: () => Promise<unknown>) {
    setMessage('')
    try {
      await work()
      setIsEditing(false)
      await reload()
    } catch (error) {
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    void run(() => changeCollection(collection.id, name, description))
  }

  function remove() {
    const question = `Delete the collection “${collection.name}”? Its papers stay in My papers.`
    if (window.confirm(question)) void run(() => deleteCollection(collection.id))
  }

  return (
    <section className="panel" aria-labelledby="collection-name">
      <h2 id="collection-name">{collection.name}</h2>
      {isEditing ? (
        <form onSubmit={save}>
          <label>
            Name
            <input
              type="text"
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            What it is for
            <input
              type="text"
              maxLength={1000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <div className="row">
            <button type="submit" className="primary" disabled={!name.trim()}>
              Save changes
            </button>
            <button type="button" onClick={() => setIsEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          {collection.description && <p>{collection.description}</p>}
          <div className="row">
            <button type="button" className="link" onClick={() => setIsEditing(true)}>
              Edit
            </button>
            <button type="button" className="link" onClick={remove}>
              Delete
            </button>
          </div>
        </>
      )}
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </section>
  )
}
