import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Collection, Paper } from './api.ts'
import { LibraryPage } from './LibraryPage.tsx'
import { choose, FIRST_CHOICES } from './libraryChoices.ts'
import { LibraryProvider } from './LibraryProvider.tsx'
import { News } from './News.tsx'
import { Shelves } from './Shelves.tsx'

const air: Paper = {
  id: 1,
  doi: null,
  title: 'Clean air',
  authors: [],
  year: 2020,
  venue: null,
  abstract: null,
  url: null,
  pdf_url: null,
  free_url: null,
  cited_by_count: null,
  is_retracted: false,
  file_name: null,
  full_text: 'none',
  is_saved: true,
  is_listed: false,
  collection_ids: [5],
  has_profile: false,
  notes: [],
  saved_method: null,
  tags: [],
  reading_status: null,
  reading_since: null,
  field_ids: [17],
  indexed_in: null,
  abstract_from: null,
}
const draft: Paper = {
  ...air,
  id: 2,
  title: 'My draft',
  file_name: 'draft.pdf',
  full_text: 'yours',
  collection_ids: [],
}
const thesis: Collection = { id: 5, name: 'Thesis', description: 'Chapter 2' }

// A tiny backend. It remembers changes, so the tests see what the user would see.
let papers: Paper[]
let collections: Collection[]
let changes: string[]
let sentBodies: unknown[]

beforeEach(() => {
  localStorage.clear()
  choose(FIRST_CHOICES)
  papers = [draft, air]
  collections = [thesis]
  changes = []
  sentBodies = []
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const method = options?.method ?? 'GET'
    if (method !== 'GET') changes.push(`${method} ${address}`)
    if (options?.body) sentBodies.push(JSON.parse(String(options.body)))
    if (address === '/api/citations') {
      const { format } = sentBodies.at(-1) as { format: string }
      const reply = { text: `Citations as ${format}`, incomplete: ['Clean air'], problem: null }
      return Promise.resolve(Response.json(reply))
    }
    if (address === '/api/comparisons/saved') return Promise.resolve(Response.json([]))
    if (address === '/api/comparison-list') return Promise.resolve(Response.json([]))
    if (method === 'GET') {
      return Promise.resolve(Response.json(address === '/api/papers' ? papers : collections))
    }
    if (method === 'DELETE' && address === '/api/papers/2/saved') papers = [air]
    if (method === 'DELETE' && address === '/api/collections/5') collections = []
    if (method === 'POST') collections = [thesis, { ...thesis, id: 6, name: 'Later' }]
    if (address === '/api/collections/6/papers/2') {
      papers = [{ ...draft, collection_ids: [6] }, air]
    }
    if (address === '/api/collections/5/papers/2') {
      papers = [{ ...draft, collection_ids: method === 'PUT' ? [5] : [] }, air]
    }
    if (address === '/api/papers/2/tags') {
      papers = [{ ...draft, tags: (sentBodies.at(-1) as { tags: string[] }).tags }]
    }
    if (method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }))
    return Promise.resolve(Response.json(method === 'POST' ? collections[1] : papers[0]))
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show() {
  render(
    <LibraryProvider>
      <Shelves />
      <LibraryPage />
      <News />
    </LibraryProvider>,
  )
}

const shownTitles = () =>
  screen
    .queryAllByRole('article')
    .map((article) => within(article).getByRole('heading').textContent)

test('lists saved papers, PDFs and one list', async () => {
  show()
  await screen.findByRole('link', { name: 'My draft' })
  expect(shownTitles()).toEqual(['My draft', 'Clean air'])
  expect(screen.getByText('In Thesis')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Your PDFs 1' }))
  expect(shownTitles()).toEqual(['My draft'])
  const link = screen.getByRole('link', { name: 'Your PDF' })
  expect(link.getAttribute('href')).toBe('/api/uploads/2/pdf')

  fireEvent.click(screen.getByRole('button', { name: 'Thesis 1' }))
  expect(shownTitles()).toEqual(['Clean air'])
  expect(screen.getByText('Chapter 2')).toBeTruthy()
})

test('sorts the papers', async () => {
  show()
  fireEvent.change(await screen.findByLabelText('Sort by'), { target: { value: 'title' } })

  expect(shownTitles()).toEqual(['Clean air', 'My draft'])
})

const openPicker = async () => {
  const [saved] = await screen.findAllByRole('button', { name: 'Saved' })
  fireEvent.click(saved)
  return saved
}
const inPicker = () => within(screen.getByRole('dialog'))
const press = (name: string) => fireEvent.click(inPicker().getByRole('button', { name }))

test('asks before removing a paper with a PDF', async () => {
  show()
  await openPicker()
  press('Remove from My papers')
  expect(screen.getByText('This also deletes Episteme’s copy of your PDF.')).toBeTruthy()
  press('Keep it')
  expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  expect(screen.queryByText(/This also deletes/)).toBeNull()
  expect(changes).toEqual([])

  press('Remove from My papers')
  press('Remove it')
  await waitFor(() => expect(shownTitles()).toEqual(['Clean air']))
})

test('keeps the place of a keyboard user when a paper is removed', async () => {
  show()
  const saved = await openPicker()
  press('Remove from My papers')
  fireEvent.keyDown(screen.getByRole('button', { name: 'Keep it' }), { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(saved)
  expect(changes).toEqual([])

  await openPicker()
  press('Remove from My papers')
  press('Remove it')
  await waitFor(() => expect(shownTitles()).toEqual(['Clean air']))
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Clean air' }))
})

test('puts a paper in a new list', async () => {
  show()
  await openPicker()
  press('+ Create list')
  fireEvent.change(inPicker().getByLabelText('Name of the list'), { target: { value: 'Later' } })
  press('Create')

  expect(await screen.findByText('In Later')).toBeTruthy()
  expect(changes).toEqual(['POST /api/collections', 'PUT /api/collections/6/papers/2'])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('Saved to “Later”.')).toBeTruthy()

  // The list used last comes first.
  await openPicker()
  const names = inPicker().getAllByRole('button', { name: /papers?/ })
  expect(names[0].textContent).toBe('Later1 paperSaved')
})

test('puts a paper in a list and takes it out again', async () => {
  show()
  await openPicker()
  fireEvent.click(inPicker().getByRole('button', { name: /^Thesis/, pressed: false }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await screen.findAllByText('In Thesis')).toHaveLength(2)

  await openPicker()
  fireEvent.click(inPicker().getByRole('button', { name: /^Thesis/, pressed: true }))
  expect(await inPicker().findByRole('button', { name: /^Thesis/, pressed: false })).toBeTruthy()
  expect(changes).toEqual(['PUT', 'DELETE'].map((one) => `${one} /api/collections/5/papers/2`))
})

test('offers to search the lists when there are many', async () => {
  collections = ['A', 'B', 'C', 'D', 'E', 'Maps'].map((name, id) => ({ ...thesis, id, name }))
  show()
  await openPicker()
  expect(inPicker().getAllByRole('listitem')).toHaveLength(6)
  fireEvent.change(inPicker().getByLabelText('Find a list'), { target: { value: 'map' } })
  expect(inPicker().getAllByRole('listitem')).toHaveLength(1)

  fireEvent.pointerDown(document.body)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('shows the lists as tiles', async () => {
  collections = [thesis, { ...thesis, id: 6, name: 'Later' }]
  show()
  const tiles = within(await screen.findByRole('region', { name: 'Your lists' }))
  expect(tiles.getAllByRole('button').map((tile) => tile.textContent)).toEqual([
    'Clean airThesis1 paper',
    'No papers yetLater0 papers',
    '+ Create list',
  ])

  fireEvent.click(tiles.getByRole('button', { name: /Later/ }))
  expect(screen.getByRole('heading', { name: 'My papers: Later' })).toBeTruthy()
  expect(screen.getByText(/^This list is empty\./)).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Your lists' })).toBeNull()
})

test('makes a new list in the sidebar', async () => {
  show()
  await screen.findAllByRole('article')
  const shelves = within(document.querySelector<HTMLElement>('.shelves')!)
  fireEvent.click(shelves.getByRole('button', { name: '+ Create list' }))
  const create = () => fireEvent.click(shelves.getByRole('button', { name: 'Create' }))
  create()
  expect(screen.getByText('Type a name first.')).toBeTruthy()

  fireEvent.change(shelves.getByLabelText('Name of the list'), { target: { value: 'Later ' } })
  create()

  expect(await shelves.findByRole('button', { name: 'Later 0' })).toBeTruthy()
  expect(sentBodies).toEqual([{ name: 'Later' }])
  expect(screen.queryByLabelText('Name of the list')).toBeNull()
})

test('goes back to all papers when a list is deleted', async () => {
  vi.stubGlobal('confirm', () => true)
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Thesis 1' }))

  fireEvent.click(screen.getByRole('button', { name: 'Delete list' }))

  await waitFor(() => expect(shownTitles()).toEqual(['My draft', 'Clean air']))
})

test('can try again when the backend starts late', async () => {
  const working = fetch
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no connection')))
  show()
  const again = await screen.findByRole('button', { name: 'Try again' })

  vi.stubGlobal('fetch', working)
  fireEvent.click(again)

  expect(await screen.findByRole('link', { name: 'My draft' })).toBeTruthy()
})

const byReading: () => Paper[] = () => {
  const waiting = { ...air, reading_status: 'to_read' as const }
  return [
    { ...waiting, id: 3, title: 'Later', reading_since: '2026-02-01T00:00' },
    { ...waiting, reading_since: '2026-01-01T00:00' },
    { ...draft, reading_status: 'reading', reading_since: '2026-03-01T00:00' },
    { ...air, id: 4, title: 'Done', reading_status: 'finished', reading_since: '2026-01-01T00:00' },
  ]
}

test('lists the papers by reading progress under all papers', async () => {
  papers = byReading()
  show()
  const arrow = await screen.findByRole('button', { name: 'Show what you are reading' })
  expect(screen.queryByRole('button', { name: 'To read 2' })).toBeNull()
  fireEvent.click(arrow)

  fireEvent.click(screen.getByRole('button', { name: 'To read 2' }))
  expect(shownTitles()).toEqual(['Clean air', 'Later'])
  fireEvent.click(screen.getByRole('button', { name: 'Reading now 1' }))
  expect(shownTitles()).toEqual(['My draft'])
  fireEvent.click(screen.getByRole('button', { name: 'Finished 1' }))
  expect(shownTitles()).toEqual(['Done'])
})

test('sorts by reading progress', async () => {
  papers = byReading()
  show()
  const sort = await screen.findByLabelText('Sort by')
  const firstBy = (name: string) => {
    const option = within(sort).getByRole<HTMLOptionElement>('option', { name })
    fireEvent.change(sort, { target: { value: option.value } })
    return shownTitles()
  }
  expect(firstBy('To read first')).toEqual(['Later', 'Clean air', 'My draft', 'Done'])
  expect(firstBy('Reading now first')).toEqual(['My draft', 'Later', 'Clean air', 'Done'])
  expect(firstBy('Finished first')).toEqual(['Done', 'Later', 'Clean air', 'My draft'])
})

test('saves the reading status', async () => {
  papers = [{ ...draft, reading_status: 'reading' }]
  show()
  fireEvent.change(await screen.findByLabelText('Reading'), { target: { value: 'finished' } })
  await waitFor(() => expect(sentBodies).toEqual([{ status: 'finished' }]))
  expect(changes).toEqual(['PUT /api/papers/2/reading'])
})

test('shows the newest note, and a way to the others', async () => {
  const notes = ['Newest', 'Middle', 'Oldest'].map((text, id) => ({ id, text, written_at: null }))
  papers = [{ ...draft, notes }]
  show()
  expect(await screen.findByText('Newest')).toBeTruthy()
  expect(screen.queryByText('Oldest')).toBeNull()
  const all = screen.getByRole('link', { name: 'See all 3 notes' })
  expect(all.getAttribute('href')).toBe('#paper/2')
})

test('filters by tag, and offers the tags of other papers', async () => {
  papers = [{ ...draft, tags: ['Sleep'] }, air]
  show()
  expect(await screen.findByRole('button', { name: 'Change tags' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Add tags' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Sleep' }))
  await waitFor(() => expect(sentBodies).toEqual([{ tags: ['Sleep'] }]))
  expect(changes).toEqual(['PUT /api/papers/1/tags'])

  fireEvent.change(screen.getByLabelText('Tag'), { target: { value: 'Sleep' } })
  expect(shownTitles()).toEqual(['My draft'])
})

test('has one button for the tags, also while the first or last one changes', async () => {
  papers = [draft]
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Add tags' }))
  fireEvent.change(screen.getByLabelText('Name of a new tag'), { target: { value: 'Sleep' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText(/^Tags: Sleep/)
  const buttons = () => screen.getAllByRole('button', { name: /tags$/ })
  expect(buttons()).toHaveLength(1)

  fireEvent.click(buttons()[0])
  expect(buttons()).toHaveLength(1)
  fireEvent.click(buttons()[0])
  fireEvent.click(screen.getByRole('checkbox', { name: 'Sleep' }))
  await screen.findByText(/^Tags: none/)
  expect(buttons()).toHaveLength(1)
  fireEvent.click(buttons()[0])
  expect(screen.getByRole('button', { name: 'Add tags' })).toBeTruthy()
})

test('exports the citations of the papers that are shown', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Thesis 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Export citations (1)' }))
  expect(await screen.findByDisplayValue('Citations as apa')).toBeTruthy()
  expect(screen.getByText(/does not know the authors or the year of: Clean air/)).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'ris' } })
  expect(await screen.findByDisplayValue('Citations as ris')).toBeTruthy()
  expect(sentBodies.at(-1)).toEqual({ paper_ids: [1], format: 'ris' })
})

test('shows a big library 50 papers at a time', async () => {
  papers = Array.from({ length: 120 }, (_, index) => ({ ...air, id: index + 1 }))
  show()
  await screen.findByRole('button', { name: 'Show 50 more' })
  const count = () => screen.getAllByRole('article').length
  expect(count()).toBe(50)

  fireEvent.click(screen.getByRole('button', { name: 'Show 50 more' }))
  expect(count()).toBe(100)
  fireEvent.click(screen.getByRole('button', { name: 'Show all 120' }))
  expect(count()).toBe(120)
  expect(screen.queryByRole('button', { name: /^Show (all )?\d/ })).toBeNull()

  cleanup() // The user opens a paper and comes back.
  show()
  await screen.findByRole('button', { name: 'Thesis 120' })
  expect(count()).toBe(120)

  fireEvent.click(screen.getByRole('button', { name: 'Thesis 120' }))
  expect(count()).toBe(50)
})

test('finds papers by title, author, tag and notes', async () => {
  papers = [
    { ...draft, authors: ['Jessica Röhner'], tags: ['Sleep'] },
    { ...air, notes: [1, 2].map((id) => ({ id, text: `Read chapter ${id}`, written_at: null })) },
  ]
  show()
  const box = await screen.findByLabelText('Find in My papers')
  const find = (words: string) => fireEvent.change(box, { target: { value: words } })

  for (const words of ['DRAFT', 'rohner', 'sleep', 'jessica my']) {
    find(words)
    expect(shownTitles()).toEqual(['My draft'])
  }
  find('chapter 1')
  expect(shownTitles()).toEqual(['Clean air'])
  expect(screen.getByText('Found 1 of 2 papers here.')).toBeTruthy()

  find('jessica air')
  expect(shownTitles()).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }))
  expect(shownTitles()).toEqual(['My draft', 'Clean air'])
})

test('searches inside a list, and is still there after another page', async () => {
  papers = [draft, air, { ...air, id: 3, title: 'Clean water' }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Thesis 2' }))
  fireEvent.change(screen.getByLabelText('Find in My papers'), { target: { value: 'water' } })
  expect(shownTitles()).toEqual(['Clean water'])

  cleanup() // The user opens a paper and comes back.
  show()
  await screen.findByText('Found 1 of 2 papers here.')
  expect(shownTitles()).toEqual(['Clean water'])
})
