import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Comparison, Paper } from './api.ts'
import { ComparePage } from './ComparePage.tsx'
import { ComparisonPage } from './ComparisonPage.tsx'
import { LibraryProvider } from './LibraryProvider.tsx'

function makePaper(id: number, title: string, change: Partial<Paper> = {}): Paper {
  return {
    id,
    doi: null,
    title,
    authors: [],
    year: 2020,
    venue: null,
    abstract: 'We asked students.',
    url: null,
    pdf_url: null,
    cited_by_count: 5,
    is_retracted: false,
    file_name: null,
    is_saved: true,
    collection_ids: [],
    has_profile: false,
    note: null,
    saved_method: null,
    field_ids: [17],
    ...change,
  }
}

const quote = { text: 'We used ANOVA.', page: 3, section: 'methods' }
const comparison: Comparison = {
  id: 4,
  made_at: '2026-12-24T10:00:00Z',
  result: {
    papers: [
      { id: 1, title: 'Sleep', source: 'pdf', field_ids: [27, 28] },
      { id: 2, title: 'Memory', source: 'abstract', field_ids: [28] },
    ],
    topics: {
      techniques: [
        {
          name: 'ANOVA',
          mentions: [
            { paper_id: 1, words: 'ANOVA', quotes: [quote], is_exact: true },
            { paper_id: 2, words: 'variance test', quotes: [quote], is_exact: false },
          ],
        },
        {
          name: 'Diary study',
          mentions: [{ paper_id: 1, words: 'diary', quotes: [quote], is_exact: true }],
        },
      ],
      datasets: [],
      metrics: [],
      regions: [],
      assumptions: [],
    },
    model: 'gemini',
  },
}

// A tiny backend. A paper gets a profile when the page asks for one.
let papers: Paper[]
let sent: string[]
let limitAt: string

beforeEach(() => {
  papers = [
    makePaper(1, 'Sleep', { has_profile: true, file_name: 'sleep.pdf' }),
    makePaper(2, 'Memory'),
    makePaper(3, 'Dreams'),
    makePaper(4, 'Nothing to read', { abstract: null }),
  ]
  sent = []
  limitAt = ''
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const method = options?.method ?? 'GET'
    if (method !== 'GET') sent.push(`${method} ${address} ${String(options?.body ?? '')}`.trim())
    if (method === 'POST' && address === limitAt) {
      const detail = { code: 'limit_reached', message: 'Used up for today.' }
      return Promise.resolve(Response.json({ detail }, { status: 429 }))
    }
    const id = Number(address.match(/^\/api\/papers\/(\d+)\/profile$/)?.[1])
    if (id && method === 'POST') {
      papers = papers.map((one) => (one.id === id ? { ...one, has_profile: true } : one))
    }
    if (id) {
      const paper = papers.find((one) => one.id === id)
      return Promise.resolve(Response.json({ paper, profile: null, questions: [] }))
    }
    if (address === '/api/papers') return Promise.resolve(Response.json(papers))
    if (address === '/api/papers/1/references') {
      return Promise.resolve(Response.json([makePaper(9, 'An older study')]))
    }
    if (address === '/api/comparisons') {
      return Promise.resolve(Response.json(method === 'POST' ? comparison : [comparison]))
    }
    return Promise.resolve(Response.json([]))
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.location.hash = ''
})

const show = (paperId: number | null) =>
  render(
    <LibraryProvider>
      <ComparePage paperId={paperId} />
    </LibraryProvider>,
  )
const pick = async (name: RegExp) => fireEvent.click(await screen.findByLabelText(name))

test('says what it costs, makes only the missing profiles, then compares', async () => {
  show(null)
  await pick(/^Sleep/)
  expect(screen.getByText('Pick at least one more paper.')).toBeTruthy()
  await pick(/^Memory/)

  expect(screen.getByText('This needs 2 Gemini requests')).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>(/^Nothing to read/).disabled).toBe(true)
  expect(sent).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Compare 2 papers' }))

  await waitFor(() => expect(window.location.hash).toBe('#comparison/4'))
  expect(sent).toEqual(['POST /api/papers/2/profile', 'POST /api/comparisons {"paper_ids":[1,2]}'])
})

test('warns about different fields, and still lets the user compare', async () => {
  papers = [
    makePaper(1, 'Sleep', { field_ids: [27, 28] }),
    makePaper(2, 'Memory', { field_ids: [28] }),
    makePaper(3, 'Dreams', { field_ids: [12] }),
  ]
  show(null)
  await pick(/^Sleep/)
  await pick(/^Memory/)
  // Their main fields differ, but both belong to neuroscience.
  expect(screen.queryByText('These papers are from different fields')).toBeNull()

  await pick(/^Dreams/)

  expect(screen.getByText('These papers are from different fields')).toBeTruthy()
  expect(screen.getByText('Arts and humanities:')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Compare 3 papers' })).toBeTruthy()
})

test('looks up the field of papers saved earlier', async () => {
  papers = [makePaper(1, 'Sleep', { field_ids: null }), makePaper(2, 'Memory')]
  show(null)

  expect(await screen.findByText(/Field unknown/)).toBeTruthy()
  await waitFor(() => expect(sent).toEqual(['POST /api/papers/fields']))
})

test('keeps finished profiles when the allowance runs out', async () => {
  limitAt = '/api/papers/3/profile'
  show(null)
  await pick(/^Memory/)
  await pick(/^Dreams/)
  expect(screen.getByText('This needs 3 Gemini requests')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Compare 2 papers' }))

  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('It stopped at “Dreams”.')
  expect(screen.getByText('This needs 2 Gemini requests')).toBeTruthy()
})

test('offers the papers that a paper cites', async () => {
  show(1)

  expect((await screen.findByLabelText<HTMLInputElement>(/^Sleep/)).checked).toBe(true)
  await pick(/^An older study/)
  expect(screen.getByRole('button', { name: 'Compare 2 papers' })).toBeTruthy()
})

test('shows the papers and quotes behind each bar', async () => {
  render(
    <LibraryProvider>
      <ComparisonPage id={4} />
    </LibraryProvider>,
  )

  const bar = (await screen.findByText('ANOVA')).closest('details')
  if (!bar) throw new Error('The bar does not open.')
  expect(within(bar).getByTitle('2 of 2 papers')).toBeTruthy()
  expect(within(bar).getByText('Its words: “ANOVA”')).toBeTruthy()
  expect(within(bar).getByText(/summary of it says “variance test”/)).toBeTruthy()
  expect(screen.getByText('Less explored here: 1 found in only one paper')).toBeTruthy()
})
