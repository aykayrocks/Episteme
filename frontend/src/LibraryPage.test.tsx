import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Collection, Paper } from './api.ts'
import { LibraryPage } from './LibraryPage.tsx'
import { LibraryProvider } from './LibraryProvider.tsx'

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
  field_ids: [17],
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

beforeEach(() => {
  papers = [draft, air]
  collections = [thesis]
  changes = []
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const method = options?.method ?? 'GET'
    if (method !== 'GET') changes.push(`${method} ${address}`)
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
  expect(screen.getByText('Saved in Thesis')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Your PDFs (1)' }))
  expect(shownTitles()).toEqual(['My draft'])
  const link = screen.getByRole('link', { name: 'Your PDF' })
  expect(link.getAttribute('href')).toBe('/api/uploads/2/pdf')

  fireEvent.click(screen.getByRole('button', { name: 'Thesis (1)' }))
  expect(shownTitles()).toEqual(['Clean air'])
  expect(screen.getByText('Chapter 2')).toBeTruthy()
})

test('sorts the papers', async () => {
  show()
  fireEvent.change(await screen.findByLabelText('Sort by'), { target: { value: 'title' } })

  expect(shownTitles()).toEqual(['Clean air', 'My draft'])
})

test('asks before removing a paper with a PDF', async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('confirm', confirm)
  show()
  const [remove] = await screen.findAllByRole('button', { name: 'Remove' })

  fireEvent.click(remove)
  expect(confirm.mock.calls[0][0]).toContain('delete its copy of the PDF')
  expect(changes).toEqual([])

  fireEvent.click(remove)
  await waitFor(() => expect(shownTitles()).toEqual(['Clean air']))
})

test('puts a paper in a new collection', async () => {
  show()
  const [choose] = await screen.findAllByRole('button', { name: 'Collections' })
  fireEvent.click(choose)
  fireEvent.change(screen.getByLabelText('Name of a new collection'), {
    target: { value: 'Later' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))

  expect(await screen.findByText('Saved in Later')).toBeTruthy()
  expect(changes).toEqual(['POST /api/collections', 'PUT /api/collections/6/papers/2'])
})

test('goes back to all papers when a collection is deleted', async () => {
  vi.stubGlobal('confirm', () => true)
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Thesis (1)' }))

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
