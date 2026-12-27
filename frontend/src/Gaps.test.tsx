import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Comparison, SavedGap, SharedItem } from './api.ts'
import { collectProof, findGaps, meet } from './findGaps.ts'
import { GapMap } from './GapMap.tsx'
import { GapsPage } from './GapsPage.tsx'

const item = (name: string, ...paperIds: number[]): SharedItem => ({
  name,
  mentions: paperIds.map((paper_id) => ({
    paper_id,
    words: name,
    quotes: [{ text: `Paper ${paper_id} has ${name}.`, page: 2, section: 'methods' }],
    is_exact: true,
  })),
})

const comparison: Comparison = {
  id: 4,
  made_at: '2026-12-24T10:00:00Z',
  result: {
    papers: [1, 2, 3, 4].map((id) => ({
      id,
      title: `Study ${id}`,
      source: id === 4 ? 'abstract' : 'pdf',
      field_ids: [17],
      has_pdf: id === 1,
    })),
    topics: {
      techniques: [item('ANOVA', 1, 2), item('Survey', 3), item('Interview', 4)],
      datasets: [item('Mice', 1, 2), item('Students', 3)],
      metrics: [],
      regions: [],
      assumptions: [],
    },
    model: 'gemini',
  },
}
const [anova, , interview] = comparison.result.topics.techniques
const [mice, students] = comparison.result.topics.datasets
const look = (method: SharedItem, data: SharedItem) =>
  meet(comparison.result, ['techniques', method], ['datasets', data])

let saved: SavedGap[]
let searches: string[]

beforeEach(() => {
  saved = []
  searches = []
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    if (address === '/api/comparisons') return Promise.resolve(Response.json([comparison]))
    if (address === '/api/gaps' && options?.method === 'POST') {
      saved = [{ ...JSON.parse(String(options.body)), id: 1 }]
      return Promise.resolve(Response.json(saved[0]))
    }
    if (address === '/api/gaps') return Promise.resolve(Response.json(saved))
    if (address === '/api/gaps/1') {
      saved = []
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    if (address.startsWith('/api/search')) {
      searches.push(address)
      const paper = { id: 9, title: 'Someone did it', year: 2021 }
      return Promise.resolve(Response.json({ total: 41, papers: [paper] }))
    }
    // The papers have lost their profiles.
    const detail = { code: 'not_found', message: 'Gone.' }
    return Promise.resolve(Response.json({ detail }, { status: 404 }))
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('calls something a gap only when the papers are clear about it', () => {
  expect(look(anova, mice)).toEqual({ state: 'papers', paperIds: [1, 2] })
  expect(look(anova, students).state).toBe('open')
  // Nothing says what paper 4 studied, so it may have been mice.
  expect(look(interview, mice).state).toBe('unclear')
  const alone = item('Interview', 3)
  const result = {
    ...comparison.result,
    topics: { ...comparison.result.topics, techniques: [alone], datasets: [item('Cats', 1), students] },
  }
  // Paper 1 has no method now, so that box is unclear too.
  expect(meet(result, ['techniques', alone], ['datasets', result.topics.datasets[0]]).state).toBe(
    'unclear',
  )
  result.topics.techniques.push(item('Survey', 1))
  expect(meet(result, ['techniques', alone], ['datasets', result.topics.datasets[0]]).state).toBe(
    'nothing',
  )
})

test('words a gap as being about the papers analysed, with a quote from each paper', () => {
  const gaps = findGaps(comparison)

  expect(gaps.map((gap) => gap.title)).toEqual(['ANOVA with Students', 'Survey with Mice'])
  expect(gaps[0].why).toBe(
    'Among the 4 papers analysed, 2 use ANOVA, and 1 studies Students. In none of them did Episteme find both.',
  )
  expect(gaps[0].proof.map((one) => one.paper_id)).toEqual([1, 2, 3])
})

test('puts the quotes that name the thing first, and leaves out its other quotes', () => {
  const quote = (text: string) => ({ text, page: 1, section: 'methods' })
  const mention = { paper_id: 1, is_exact: true }
  const named = [quote('We fed them.'), quote('We used Mice.')]
  const [paper] = collectProof(comparison.result, [
    { name: 'ANOVA', mentions: [{ ...mention, words: 'ANOVA', quotes: [quote('We compared them.')] }] },
    { name: 'Mice', mentions: [{ ...mention, words: 'mice', quotes: named }] },
  ])
  expect(paper.quotes.map((one) => one.text)).toEqual(['We used Mice.', 'We compared them.'])
})

test('shows the proof behind a box of the map', () => {
  render(<GapMap result={comparison.result} />)
  // It starts with a possible gap.
  expect(screen.getByRole('heading', { name: 'ANOVA and Students' })).toBeTruthy()
  expect(screen.getByText(/none was found with both/)).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'ANOVA and Mice: 2 papers' }))

  expect(screen.getByRole('heading', { name: 'ANOVA and Mice' })).toBeTruthy()
  expect(screen.getByText('Paper 1 has Mice.')).toBeTruthy()
  expect(screen.getAllByRole('link', { name: 'Page 2 of the PDF' })[0].getAttribute('href')).toBe(
    '/api/uploads/1/pdf#page=2',
  )
  expect(screen.getByRole('button', { name: 'Interview and Mice: not clear' })).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Rows'), { target: { value: 'datasets' } })
  expect(screen.getAllByRole('columnheader').map((one) => one.textContent)).toEqual([
    'ANOVA',
    'Survey',
    'Interview',
  ])
})

test('saves a gap, forgets it, and looks in OpenAlex only when asked', async () => {
  render(<GapsPage id={null} />)
  const heading = await screen.findByRole('heading', { name: 'ANOVA with Students' })
  const gap = within(heading.closest('article')!)
  expect(screen.getByText(/only the abstract of 1 of these papers/)).toBeTruthy()
  expect(searches).toEqual([])

  fireEvent.click(gap.getByText('Save for later'))
  expect(await gap.findByText('Saved')).toBeTruthy()
  expect(saved[0]).toMatchObject({ title: 'ANOVA with Students', comparison_id: 4 })
  expect(saved[0]).not.toHaveProperty('words')
  fireEvent.click(gap.getByText('Saved'))
  expect(await gap.findByText('Save for later')).toBeTruthy()

  fireEvent.click(gap.getByRole('button', { name: /Look in all of OpenAlex/ }))
  expect(await gap.findByRole('link', { name: 'Someone did it' })).toBeTruthy()
  expect(gap.getByText(/OpenAlex has 41 papers/)).toBeTruthy()
  expect(searches).toEqual(['/api/search?q=ANOVA+Students&page=1'])
  expect(await screen.findByText('These papers have no profile any more.')).toBeTruthy()
})
