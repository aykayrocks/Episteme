import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { TrendReport } from './api.ts'
import { LibraryProvider } from './LibraryProvider.tsx'
import { TrendReportPage } from './TrendReportPage.tsx'
import { TrendsPage } from './TrendsPage.tsx'

const evidence = [{ paper: 0, quotes: ['We trained an LSTM.'] }]
const row = { name: 'LSTM', count: 9, periods: [0, 1, 2, 3, 3], change: 'up' as const, evidence }

const unchecked = { similar: [], in_openalex: null, expected: null, earlier: null }

const report: TrendReport = {
  id: 4,
  words: 'clean air',
  field: null,
  years: 10,
  made_at: '2026-12-25T08:00:00Z',
  result: {
    total: 1234,
    years: Array.from({ length: 10 }, (_, i) => ({ year: 2017 + i, papers: 10 + i, share: 1 + i })),
    author_countries: [['Kenya', 70]],
    periods: [2017, 2019, 2021, 2023, 2025].map((year) => ({
      year_from: year,
      year_to: year + 1,
      papers: 10,
    })),
    papers: [{ openalex_id: 'W1', title: 'Air with an LSTM', year: 2025, cited_by_count: 3 }],
    methods: [row],
    rare_methods: [],
    datasets: [],
    themes: [{ ...row, name: 'dust', change: null }],
    places: [],
    papers_with_place: 0,
    grid: [
      { first: 'LSTM', second: 'interviews', count: 0, evidence: [] },
      { first: 'LSTM', second: 'ARIMA', count: 2, evidence },
      { first: 'interviews', second: 'ARIMA', count: 1, evidence },
    ],
    ideas: [
      { ...unchecked, kind: 'asked', names: ['dust'], counts: [2, 0], in_openalex: 45, evidence },
      {
        ...unchecked,
        kind: 'combination',
        names: ['LSTM', 'dust'],
        counts: [0, 8],
        similar: ['GRU', 'ARIMA'],
        in_openalex: 3,
        expected: 40,
        evidence,
      },
      { ...unchecked, kind: 'place', names: ['Africa'], counts: [0, 60], evidence: [] },
    ],
    ideas_dropped: 4,
    ideas_unchecked: 1,
    questions: evidence,
  },
}

let made: unknown[]
let answer: () => Response
let shown: TrendReport

beforeEach(() => {
  made = []
  shown = report
  answer = () => Response.json(report)
  window.location.hash = '#trends'
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    if (address === '/api/keys/openalex') return Promise.resolve(Response.json({ saved: false }))
    if (address === '/api/trends' && options?.method === 'POST') {
      made.push(JSON.parse(options.body as string))
      return Promise.resolve(answer())
    }
    if (address === '/api/trends/4') return Promise.resolve(Response.json(shown))
    return Promise.resolve(Response.json([]))
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function showReport() {
  render(
    <LibraryProvider>
      <TrendReportPage id={4} />
    </LibraryProvider>,
  )
}

test('explores a topic and opens the report', async () => {
  render(<TrendsPage />)
  fireEvent.change(screen.getByLabelText('Which topic?'), { target: { value: 'clean air' } })
  fireEvent.change(screen.getByLabelText('Years'), { target: { value: '20' } })
  fireEvent.click(screen.getByRole('button', { name: 'Explore' }))

  await vi.waitFor(() => expect(window.location.hash).toBe('#trends/4'))
  expect(made).toEqual([{ words: 'clean air', field: null, years: 20 }])
})

test('asks for a key when the free searches are used up', async () => {
  const detail = { code: 'limit_reached', message: 'You have used today’s free searches.' }
  answer = () => Response.json({ detail }, { status: 429 })
  render(<TrendsPage />)
  fireEvent.change(screen.getByLabelText('Which topic?'), { target: { value: 'clean air' } })
  fireEvent.click(screen.getByRole('button', { name: 'Explore' }))

  expect(await screen.findByText(/today’s free searches/)).toBeTruthy()
  expect(screen.getByLabelText('OpenAlex key')).toBeTruthy()
})

test('words every idea as being about the papers analysed', async () => {
  showReport()

  expect(await screen.findByText('Open questions about dust')).toBeTruthy()
  expect(screen.getByText(/3 of the 1,234 papers on this topic do\. .* about 40\./)).toBeTruthy()
  expect(screen.getByText(/8 mention dust with methods that often appear beside LSTM, such as GRU, ARIMA/)).toBeTruthy()
  expect(screen.getByText(/Of the 60 papers analysed .* none names one in Africa/)).toBeTruthy()
  expect(screen.getByText(/starting points, not proof/)).toBeTruthy()
})

test('compares the growth with research as a whole, without the unfinished year', async () => {
  showReport()

  expect(await screen.findByText(/In 2025, it was 9.0\. So it grew faster/)).toBeTruthy()
})

test('shows the papers behind two methods together', async () => {
  showReport()
  fireEvent.click(await screen.findByRole('button', { name: 'LSTM with ARIMA: 2 papers' }))

  const opened = screen.getByRole('region', { name: 'LSTM with ARIMA' })
  expect(within(opened).getByText('We trained an LSTM.')).toBeTruthy()
  expect(within(opened).getByText(/1 of these 2 papers/)).toBeTruthy()
})

test('says what the check in all of OpenAlex did', async () => {
  showReport()

  expect(await screen.findByText(/looked for 7 ideas in all 1,234 papers.*left out 4/)).toBeTruthy()
  expect(screen.getByText(/One more idea could not be checked, so it is not shown/)).toBeTruthy()
})

test('does not show unchecked method pairs from an older report', async () => {
  shown = { ...report, result: { ...report.result, ideas_dropped: null } }
  showReport()

  expect(await screen.findByText(/explore “clean air” again/)).toBeTruthy()
  expect(screen.queryByText('LSTM together with dust')).toBeNull()
})
