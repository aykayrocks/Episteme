import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Paper } from './api.ts'
import { SearchPage } from './SearchPage.tsx'

const paper: Paper = {
  id: 1,
  doi: '10.1/abc',
  title: 'Clean air',
  authors: ['A. One', 'B. Two', 'C. Three', 'D. Four'],
  year: 2020,
  venue: 'Air Journal',
  abstract: 'We measured air.',
  url: 'https://doi.org/10.1/abc',
  pdf_url: null,
  cited_by_count: 1200,
  is_retracted: true,
}

// Each test decides how the backend answers a search and whether a key is saved.
let hasKey: boolean
let answers: Response[]
let searches: string[]

beforeEach(() => {
  hasKey = true
  answers = []
  searches = []
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    if (address === '/api/openalex-key') {
      if (options?.method === 'PUT') hasKey = true
      return Promise.resolve(Response.json({ saved: hasKey }))
    }
    searches.push(address)
    return Promise.resolve(answers.shift())
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function search(words: string) {
  fireEvent.change(screen.getByLabelText('What do you want to explore?'), {
    target: { value: words },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

test('shows the papers it finds, with a warning on a withdrawn one', async () => {
  answers = [Response.json({ found_by: 'words', total: 1, has_more: false, papers: [paper] })]
  render(<SearchPage />)

  search('air & noise')

  expect((await screen.findByRole('link', { name: 'Clean air' })).getAttribute('href')).toBe(paper.url)
  expect(screen.getByText('A. One, B. Two, C. Three and 1 more · 2020 · Air Journal')).toBeTruthy()
  expect(screen.getByText(/Retracted/)).toBeTruthy()
  expect(searches).toEqual(['/api/search?q=air+%26+noise&page=1'])
})

test('adds the next page below the first', async () => {
  answers = [
    Response.json({ found_by: 'words', total: 21, has_more: true, papers: [paper] }),
    Response.json({ found_by: 'words', total: 21, has_more: false, papers: [paper, { ...paper, id: 2, title: 'Noise' }] }),
  ]
  render(<SearchPage />)
  search('air')

  fireEvent.click(await screen.findByRole('button', { name: 'Show more' }))

  expect(await screen.findByText('Noise')).toBeTruthy()
  expect(screen.getAllByRole('article')).toHaveLength(2)
})

test('says when nothing was found', async () => {
  answers = [Response.json({ found_by: 'words', total: 0, has_more: false, papers: [] })]
  render(<SearchPage />)

  search('qqqq')

  expect(await screen.findByText(/No papers found/)).toBeTruthy()
})

test('asks for a key when the free searches run out', async () => {
  const detail = { code: 'limit_reached', message: 'Add your free key to continue.' }
  answers = [Response.json({ detail }, { status: 429 })]
  render(<SearchPage />)
  search('air')
  await screen.findByText(detail.message)

  fireEvent.change(screen.getByLabelText('OpenAlex key'), { target: { value: 'my-key' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await vi.waitFor(() => expect(screen.queryByLabelText('OpenAlex key')).toBeNull())
})

test('opens the paper behind a link', async () => {
  answers = [Response.json({ found_by: 'link', total: 1, has_more: false, papers: [paper] })]
  render(<SearchPage />)

  search('https://doi.org/10.1/abc')

  expect(await screen.findByText('This is the paper your link points to.')).toBeTruthy()
})

test('keeps a way to add the key when results are showing', async () => {
  hasKey = false
  answers = [Response.json({ found_by: 'words', total: 1, has_more: false, papers: [paper] })]
  render(<SearchPage />)
  await screen.findByLabelText('OpenAlex key')
  search('air')
  await screen.findByText('Clean air')
  expect(screen.queryByLabelText('OpenAlex key')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Add your free OpenAlex key' }))

  expect(screen.getByLabelText('OpenAlex key')).toBeTruthy()
})
