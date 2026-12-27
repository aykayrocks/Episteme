import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Collection, Paper } from './api.ts'
import { LibraryPage } from './LibraryPage.tsx'
import { choose, FIRST_CHOICES } from './libraryChoices.ts'
import { LibraryProvider } from './LibraryProvider.tsx'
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
  cited_by_count: null,
  is_retracted: false,
  file_name: null,
  full_text: 'none',
  is_saved: true,
  is_listed: false,
  collection_ids: [5],
  has_profile: false,
  note: null,
  saved_method: null,
  tags: [],
  reading_status: null,
  reading_page: null,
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
    </LibraryProvider>,
  )
}

const shownTitles = () =>
  screen
    .queryAllByRole('article')
    .map((article) => within(article).getByRole('heading').textContent)

test('lists saved papers, PDFs and one collection', async () => {
  show()
  await screen.findByText('My draft')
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

test('asks before removing a paper with a PDF', async () => {
  show()
  const [saved] = await screen.findAllByRole('button', { name: 'Saved' })

  fireEvent.click(saved)
  expect(screen.getByText('This also deletes Episteme’s copy of your PDF.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
  expect(screen.queryByText(/This also deletes/)).toBeNull()
  expect(changes).toEqual([])

  fireEvent.click(saved)
  fireEvent.click(screen.getByRole('button', { name: 'Remove it' }))
  await waitFor(() => expect(shownTitles()).toEqual(['Clean air']))
})

test('keeps the place of a keyboard user when a paper is removed', async () => {
  show()
  const [saved] = await screen.findAllByRole('button', { name: 'Saved' })
  fireEvent.click(saved)
  fireEvent.keyDown(screen.getByRole('button', { name: 'Keep it' }), { key: 'Escape' })
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(document.activeElement).toBe(saved)
  expect(changes).toEqual([])

  fireEvent.click(saved)
  fireEvent.click(screen.getByRole('button', { name: 'Remove it' }))
  await waitFor(() => expect(shownTitles()).toEqual(['Clean air']))
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Clean air' }))
})

test('puts a paper in a new collection', async () => {
  show()
  const [choose] = await screen.findAllByRole('button', { name: 'Collections' })
  fireEvent.click(choose)
  fireEvent.change(screen.getByLabelText('Name of a new collection'), {
    target: { value: 'Later' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))

  expect(await screen.findByText('In Later')).toBeTruthy()
  expect(changes).toEqual(['POST /api/collections', 'PUT /api/collections/6/papers/2'])
})

test('makes a new collection in the sidebar', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: '+ New collection' }))
  const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  create()
  expect(screen.getByText('Type a name first.')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Name of the collection'), { target: { value: 'Later ' } })
  create()

  expect(await screen.findByRole('button', { name: 'Later 0' })).toBeTruthy()
  expect(sentBodies).toEqual([{ name: 'Later' }])
  expect(screen.queryByLabelText('Name of the collection')).toBeNull()
})

test('goes back to all papers when a collection is deleted', async () => {
  vi.stubGlobal('confirm', () => true)
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Thesis 1' }))

  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

  await waitFor(() => expect(shownTitles()).toEqual(['My draft', 'Clean air']))
})

test('can try again when the backend starts late', async () => {
  const working = fetch
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no connection')))
  show()
  const again = await screen.findByRole('button', { name: 'Try again' })

  vi.stubGlobal('fetch', working)
  fireEvent.click(again)

  expect(await screen.findByText('My draft')).toBeTruthy()
})

test('shows the reading list with the current paper first', async () => {
  const waiting = { ...air, reading_status: 'to_read' as const, reading_since: '2026-01-01T00:00' }
  const later = { ...air, id: 3, title: 'Later', reading_status: 'to_read' as const }
  const current = { ...draft, reading_status: 'reading' as const, reading_page: 4 }
  papers = [
    { ...later, reading_since: '2026-02-01T00:00' },
    waiting,
    { ...current, reading_since: '2026-03-01T00:00' },
    { ...air, id: 4, title: 'Done', reading_status: 'finished', reading_since: '2026-01-01T00:00' },
  ]
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Reading list 3' }))
  expect(shownTitles()).toEqual(['My draft', 'Clean air', 'Later'])
  expect((screen.getByLabelText('I am on page') as HTMLInputElement).value).toBe('4')

  fireEvent.click(screen.getByRole('button', { name: 'Finished 1' }))
  expect(shownTitles()).toEqual(['Done'])
})

test('saves the reading status and the page', async () => {
  papers = [{ ...draft, reading_status: 'reading', reading_page: 4 }]
  show()
  const page = await screen.findByLabelText('I am on page')
  fireEvent.change(page, { target: { value: '12' } })
  expect(sentBodies).toEqual([])
  fireEvent.blur(page)
  await waitFor(() => expect(sentBodies).toEqual([{ status: 'reading', page: 12 }]))

  await waitFor(() => expect(screen.getByLabelText('Reading').hasAttribute('disabled')).toBe(false))
  fireEvent.change(screen.getByLabelText('Reading'), { target: { value: 'finished' } })
  await waitFor(() => expect(sentBodies[1]).toMatchObject({ status: 'finished' }))
  expect(changes[1]).toBe('PUT /api/papers/2/reading')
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
  expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull()

  cleanup() // The user opens a paper and comes back.
  show()
  await screen.findByRole('button', { name: 'Thesis 120' })
  expect(count()).toBe(120)

  fireEvent.click(screen.getByRole('button', { name: 'Thesis 120' }))
  expect(count()).toBe(50)
})

test('finds papers by title, author, tag and note', async () => {
  papers = [
    { ...draft, authors: ['Jessica Röhner'], tags: ['Sleep'] },
    { ...air, note: 'Read this for chapter two' },
  ]
  show()
  const box = await screen.findByLabelText('Find in My papers')
  const find = (words: string) => fireEvent.change(box, { target: { value: words } })

  for (const words of ['DRAFT', 'rohner', 'sleep', 'jessica my']) {
    find(words)
    expect(shownTitles()).toEqual(['My draft'])
  }
  find('chapter')
  expect(shownTitles()).toEqual(['Clean air'])
  expect(screen.getByText('Found 1 of 2 papers here.')).toBeTruthy()

  find('jessica air')
  expect(shownTitles()).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }))
  expect(shownTitles()).toEqual(['My draft', 'Clean air'])
})

test('searches inside a collection, and is still there after another page', async () => {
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
