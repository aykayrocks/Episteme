import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { changeCollection, deleteCollection, Problem, type Collection, type Paper } from './api.ts'
import { AnswerText } from './AnswerText.tsx'
import { Boards } from './Boards.tsx'
import { Citations } from './Citations.tsx'
import { DownloadChoices } from './DownloadButton.tsx'
import { focusNextTo } from './focusNextTo.ts'
import { listTags, useLibrary } from './library.ts'
import {
  AT_ONCE,
  choose,
  findPapers,
  useChoices,
  type Order,
  type View,
} from './libraryChoices.ts'
import { belongs, findView, nameView, READING_LISTS } from './libraryViews.ts'
import { PaperCard } from './PaperCard.tsx'
import { SavedComparisons } from './SavedComparisons.tsx'
import { SavedGaps } from './SavedGaps.tsx'

export function LibraryPage() {
  const { papers, collections, problem, reload } = useLibrary()
  const choices = useChoices()
  const [isCiting, setIsCiting] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const list = useRef<HTMLOListElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const { order, words, most } = choices

  // The backend may have started after the page did.
  useEffect(() => {
    void reload()
  }, [reload])

  // The tile or link that opened a list is gone then, and the user may have scrolled down.
  useEffect(() => {
    if (document.activeElement === document.body) title.current?.focus()
  }, [choices.view])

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

  // The lists themselves are in the sidebar, which a phone hides. So the title names the open one.
  const view = findView(choices.view, collections)
  const collection = collections.find((one) => one.id === view)
  const listName = nameView(view, collections)
  const isByReading = READING_LISTS.some((one) => one.view === view)
  // The last paper with the chosen tag may have lost it.
  const tags = listTags(papers)
  const tag = tags.includes(choices.tag) ? choices.tag : ''
  const inView = papers.filter(
    (paper) => belongs(paper, view) && (!tag || paper.tags.includes(tag)),
  )
  const isSearching = words.trim() !== ''
  const shown = sortPapers(findPapers(inView, words), order, view)

  const fileTitle = `My papers and notes${listName ? `: ${listName}` : ''}`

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
            placeholder="A title, author, tag or word from your notes"
            onChange={(event) => {
              choose({ words: event.target.value })
              // The citations would be made again after every letter.
              setIsCiting(false)
            }}
          />
        </div>
      )}
      <div className="filters">
        {shown.length > 1 && (
          <label>
            Sort by
            <select value={order} onChange={(event) => choose({ order: event.target.value as Order })}>
              <option value="saved">{nameUsualOrder(view)}</option>
              <option value="newest">Newest</option>
              <option value="cited">Most cited</option>
              <option value="title">Title</option>
              {!isByReading &&
                READING_LISTS.map((one) => (
                  <option key={one.view} value={one.view}>
                    {one.name} first
                  </option>
                ))}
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
        {shown.length > 0 && (
          <button
            type="button"
            className="small"
            aria-expanded={isDownloading}
            onClick={() => setIsDownloading(!isDownloading)}
          >
            Download my notes ({shown.length})
          </button>
        )}
      </div>
      {isCiting && shown.length > 0 && <Citations paperIds={shown.map((paper) => paper.id)} />}
      {isDownloading && shown.length > 0 && (
        <DownloadChoices
          title={fileTitle}
          describe={async () =>
            (await import('./download/notesFile.ts')).describeNotes(fileTitle, shown)
          }
        />
      )}

      <p role="status" className="facts">
        {isSearching && inView.length > 0 && `Found ${shown.length} of ${inView.length} papers here.`}
      </p>
      {shown.length === 0 && isSearching && inView.length > 0 ? (
        <p>
          No paper here has all of these words in its title, authors, tags or your notes.{' '}
          <button type="button" className="link" onClick={() => choose({ words: '' })}>
            Clear the search
          </button>
        </p>
      ) : shown.length === 0 ? (
        <p>{tag ? `No paper here has the tag “${tag}”.` : explainEmpty(view)}</p>
      ) : (
        <ol ref={list} className="papers cards">
          {shown.slice(0, most).map((paper, index) => (
            <li key={paper.id}>
              <PaperCard
                paper={paper}
                showsActions
                onRemoved={() => focusNextTo(list.current?.children[index], 'h2 a')}
              />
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
      <h2 ref={title} tabIndex={-1} className="page-title handwritten">
        My papers{listName && `: ${listName}`}
      </h2>
      {collection && <ListHeader key={collection.id} list={collection} />}
      {view === 'all' && (papers.length > 0 || collections.length > 0) && (
        <>
          <Boards papers={papers} />
          <h2>All papers</h2>
        </>
      )}
      {view === 'gaps' ? <SavedGaps /> : view === 'comparisons' ? <SavedComparisons /> : shelf}
    </>
  )
}

function nameUsualOrder(view: View): string {
  if (view === 'to_read') return 'What to read next'
  if (view === 'reading') return 'Last started'
  return view === 'finished' ? 'Last finished' : 'Last saved'
}

/** The backend already sends the last saved paper first. A paper without a year goes last. */
function sortPapers(papers: Paper[], order: Order, view: View): Paper[] {
  if (order === 'to_read' || order === 'reading' || order === 'finished') {
    const rank = (paper: Paper) => (paper.reading_status === order ? 0 : 1)
    return papers.toSorted((a, b) => rank(a) - rank(b))
  }
  if (order === 'saved') {
    // What has waited longest.
    if (view === 'to_read') return papers.toSorted(compareDates)
    if (view === 'reading' || view === 'finished') return papers.toSorted((a, b) => compareDates(b, a))
    return papers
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

function explainEmpty(view: View): ReactNode {
  if (view === 'all') {
    return (
      <>
        Nothing saved yet. Press Save beside a paper in <a href="#question">Question</a>, or upload a
        PDF there.
      </>
    )
  }
  const allPapers = (
    <button type="button" className="link" onClick={() => choose({ view: 'all' })}>
      All papers
    </button>
  )
  const status = READING_LISTS.find((one) => one.view === view)
  if (status) {
    return (
      <>
        No papers here yet. Open {allPapers} and choose “{status.name}” under a paper.
      </>
    )
  }
  if (view === 'pdfs') return 'You have not uploaded a PDF yet.'
  if (view === 'methods') {
    return 'No saved methodologies yet. Open a paper, go to Methodology in its profile, and press “Save this methodology”.'
  }
  return (
    <>
      This list is empty. Press Save beside a paper in <a href="#question">Question</a> or{' '}
      {allPapers}, and choose this list.
    </>
  )
}

/** What one of the user's own lists is for, and buttons to change or delete it. */
function ListHeader({ list }: { list: Collection }) {
  const { reload } = useLibrary()
  const [isEditing, setIsEditing] = useState(false)
  const [name, setName] = useState(list.name)
  const [description, setDescription] = useState(list.description ?? '')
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
    void run(() => changeCollection(list.id, name, description))
  }

  function remove() {
    const question = `Delete the list “${list.name}”? Its papers stay in My papers.`
    if (window.confirm(question)) void run(() => deleteCollection(list.id))
  }

  return (
    <section className="list-header" aria-label="This list">
      {isEditing ? (
        <form className="panel" onSubmit={save}>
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
          {list.description && <p>{list.description}</p>}
          <div className="row">
            <button type="button" className="small" onClick={() => setIsEditing(true)}>
              Rename
            </button>
            <button type="button" className="small" onClick={remove}>
              Delete list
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
