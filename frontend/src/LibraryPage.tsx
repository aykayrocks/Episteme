import { useEffect, useState, type FormEvent } from 'react'
import { changeCollection, deleteCollection, Problem, type Collection, type Paper } from './api.ts'
import { AnswerText } from './AnswerText.tsx'
import { useLibrary } from './library.ts'
import { PaperCard } from './PaperCard.tsx'

type View = 'all' | 'pdfs' | 'methods' | number // A number is the ID of a collection.

type Order = 'saved' | 'newest' | 'cited' | 'title'

export function LibraryPage() {
  const { papers, collections, problem, reload } = useLibrary()
  const [order, setOrder] = useState<Order>('saved')
  const [chosen, setChosen] = useState<View>('all')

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
  if (!papers) return <p>Loading…</p>

  // The chosen collection may have been deleted.
  const collection = collections.find((one) => one.id === chosen)
  const view = typeof chosen === 'number' && !collection ? 'all' : chosen
  const shown = sortPapers(
    papers.filter((paper) => belongs(paper, view)),
    order,
  )
  const views: { view: View; name: string }[] = [
    { view: 'all', name: 'All papers' },
    { view: 'pdfs', name: 'Your PDFs' },
    { view: 'methods', name: 'Saved methodologies' },
    ...collections.map((one) => ({ view: one.id, name: one.name })),
  ]

  return (
    <>
      <div className="row" role="group" aria-label="Which papers to show">
        {views.map((one) => (
          <button
            key={one.view}
            type="button"
            className="chip"
            aria-pressed={one.view === view}
            onClick={() => setChosen(one.view)}
          >
            {one.name} ({papers.filter((paper) => belongs(paper, one.view)).length})
          </button>
        ))}
      </div>

      {collection && <CollectionHeader key={collection.id} collection={collection} />}

      {shown.length > 1 && (
        <div className="filters">
          <label>
            Sort by
            <select value={order} onChange={(event) => setOrder(event.target.value as Order)}>
              <option value="saved">Last saved</option>
              <option value="newest">Newest</option>
              <option value="cited">Most cited</option>
              <option value="title">Title</option>
            </select>
          </label>
        </div>
      )}

      {shown.length === 0 ? (
        <p>{explainEmpty(view)}</p>
      ) : (
        <ol className="papers">
          {shown.map((paper) => (
            <li key={paper.id}>
              <PaperCard paper={paper} />
              {view === 'methods' && paper.saved_method && (
                <div className="choices">
                  <AnswerText answer={paper.saved_method} paper={paper} />
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  )
}

/** The backend already sends the last saved paper first. A paper without a year goes last. */
function sortPapers(papers: Paper[], order: Order): Paper[] {
  if (order === 'saved') return papers
  return papers.toSorted((a, b) => {
    if (order === 'title') return a.title.localeCompare(b.title)
    if (order === 'newest') return (b.year ?? 0) - (a.year ?? 0)
    return (b.cited_by_count ?? -1) - (a.cited_by_count ?? -1)
  })
}

function belongs(paper: Paper, view: View): boolean {
  if (view === 'all') return true
  if (view === 'pdfs') return paper.full_text === 'yours'
  if (view === 'methods') return paper.saved_method !== null
  return paper.collection_ids.includes(view)
}

function explainEmpty(view: View): string {
  if (view === 'all') return 'Nothing here yet. Find a paper and press Save, or upload a PDF.'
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
