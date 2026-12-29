import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Comparison, SavedGap, SharedItem } from './api.ts'
import { collectProof, findGaps, meet } from './findGaps.ts'
import { GapsPage } from './GapsPage.tsx'
import { SavedGaps } from './SavedGaps.tsx'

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
  saved_name: null,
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
const older: Comparison = {
  ...comparison,
  id: 3,
  made_at: '2026-12-20T10:00:00Z',
  result: { ...comparison.result, papers: comparison.result.papers.slice(1, 3) },
}
const [anova, , interview] = comparison.result.topics.techniques
const [mice, students] = comparison.result.topics.datasets
const look = (method: SharedItem, data: SharedItem) =>
  meet(comparison.result, ['techniques', method], ['datasets', data])

const missing = { state: 'not_stated', text: '', quotes: [] }
const profile = {
  paper: { id: 2, title: 'Study 2', year: 2021 },
  profile: {
    answers: {
      future_work: {
        state: 'found',
        text: 'Study more mice.',
        quotes: [{ text: 'More mice are needed.', page: 4, section: 'discussion' }],
      },
      limitations: missing,
    },
    source: { kind: 'pdf', is_partial: false },
  },
}

let saved: SavedGap[]
let searches: string[]

beforeEach(() => {
  saved = []
  searches = []
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    if (address === '/api/comparisons') return Promise.resolve(Response.json([comparison, older]))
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
    if (address === '/api/papers/2/profile') return Promise.resolve(Response.json(profile))
    // The other papers have lost their profiles.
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

  expect(gaps.map((gap) => gap.title)).toEqual([
    'None of the 4 papers used ANOVA with Students.',
    'None of the 4 papers used Survey with Mice.',
  ])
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

/** The same papers, with the countries where their data comes from. */
function withRegions(...regions: SharedItem[]): Comparison {
  const { result } = comparison
  return { ...comparison, result: { ...result, topics: { ...result.topics, regions } } }
}
const titles = (one: Comparison) => findGaps(one).map((gap) => gap.title)

test('says which places are missing, when the country of every paper is known', () => {
  const places = withRegions(item('Kenya', 1, 2), item('USA', 3), item('India', 4))

  expect(titles(places).slice(0, 2)).toEqual([
    'None of the 4 papers used data from more than one country.',
    'None of the 4 papers has data from Europe or South America.',
  ])
  // The search names a thing that several papers studied.
  expect(findGaps(places)[1].words).toBe('Mice Europe')
})

test('does not say that every paper has one country when one of them has two', () => {
  const places = withRegions(item('Kenya', 1, 2, 3, 4), item('India', 4))

  expect(titles(places)[0]).toBe(
    'None of the 4 papers has data from Europe, North America, or South America.',
  )
})

test.each([
  ['a paper names no place', [item('Kenya', 1, 2, 3)]],
  ['a place is not a country that we know', [item('Kenya', 1, 2, 3), item('Worldwide', 4)]],
])('says nothing about places when %s', (_, regions) => {
  expect(titles(withRegions(...regions)).join()).not.toMatch(/data from (Europe|more)/)
})

test('saves a gap, forgets it, and looks in OpenAlex only when asked', async () => {
  const title = 'None of the 4 papers used ANOVA with Students.'
  render(<GapsPage id={null} />)
  const heading = await screen.findByRole('heading', { name: title })
  const gap = within(heading.closest('article')!)
  expect(screen.getByText(/only the abstract of 1 of these papers/)).toBeTruthy()
  expect(searches).toEqual([])

  fireEvent.click(gap.getByText('Save for later'))
  expect(await gap.findByText('Saved')).toBeTruthy()
  expect(saved[0]).toMatchObject({ title, comparison_id: 4, kind: 'papers' })
  expect(saved[0]).not.toHaveProperty('words')
  fireEvent.click(gap.getByText('Saved'))
  expect(await gap.findByText('Save for later')).toBeTruthy()

  fireEvent.click(gap.getByRole('button', { name: 'Search all papers for “ANOVA Students”' }))
  expect(await gap.findByRole('link', { name: 'Someone did it' })).toBeTruthy()
  expect(gap.getByText(/OpenAlex has 41 papers/)).toBeTruthy()
  expect(searches).toEqual(['/api/search?q=ANOVA+Students&page=1'])
})

test('says which comparison the gaps come from, and lets the user choose another', async () => {
  window.location.hash = '#gaps'
  render(<GapsPage id={null} />)
  const menu = await screen.findByRole<HTMLSelectElement>('combobox', { name: /this comparison/ })
  expect(menu.selectedOptions[0].text).toBe('Dec 24, 2026: Study 1 and 3 other papers')

  fireEvent.change(menu, { target: { value: '3' } })
  await vi.waitFor(() => expect(window.location.hash).toBe('#gaps/3'))
  cleanup()
  render(<GapsPage id={3} />)
  expect(await screen.findByRole('heading', { name: 'What neither of the 2 papers did' })).toBeTruthy()
})

test('keeps what the authors want studied next, and which papers a saved gap is about', async () => {
  render(<GapsPage id={null} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Save for later: Study 2' }))
  await vi.waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]).toMatchObject({ kind: 'authors', question: 'Study more mice.', why: '' })
  cleanup()

  saved = [...saved, { ...findGaps(comparison)[0], id: 2 }]
  render(<SavedGaps />)
  expect(await screen.findByText('Study more mice.')).toBeTruthy()
  expect(screen.getByText('Not stated.')).toBeTruthy()
  const which = (await screen.findByText('Which 4 papers?')).closest('details')!
  expect(within(which).getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Study 1',
    'Study 2',
    'Study 3',
    'Study 4',
  ])
  fireEvent.click(screen.getByRole('button', { name: 'Download' }))
  expect(screen.getAllByRole('button', { name: /^(Word|PDF|Excel)$/ })).toHaveLength(2)
})

test('has nothing to download before a gap is saved', async () => {
  render(<SavedGaps />)
  expect(await screen.findByText(/You have not saved a gap yet/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Download' })).toBeNull()
})
