import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Comparison, Paper, ProfileReply, SearchReply, TrendReport } from '../src/api.ts'
import { App } from '../src/App.tsx'
import { choose, FIRST_CHOICES } from '../src/libraryChoices.ts'
import { createBackend } from './backend.ts'
import { loadTexts, loadTrends, samples } from './samples.ts'

let backend: ReturnType<typeof createBackend>

beforeEach(() => {
  backend = createBackend()
  vi.stubGlobal('fetch', vi.fn(backend))
  window.location.hash = ''
  // My papers remembers the list that the test before this one opened.
  choose(FIRST_CHOICES)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function ask<Reply>(address: string, method = 'GET', body?: unknown): Promise<Reply> {
  const reply = await backend(address, { method, body: body ? JSON.stringify(body) : undefined })
  if (!reply.ok) throw new Error((await reply.json()).detail.code)
  return (reply.status === 204 ? null : await reply.json()) as Reply
}

const letters = (text: string) => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

test('we may show every sample, and none of them holds a key', async () => {
  expect(samples.papers.every((one) => ['CC BY', 'CC0'].includes(one.licence))).toBe(true)
  const everything = JSON.stringify([samples, await loadTexts(), await loadTrends()])
  expect(everything).not.toMatch(/AIza[\w-]{20}|api_key=/)
})

test('every example topic finds papers', async () => {
  for (const topic of Object.keys(samples.topics)) {
    const reply = await ask<SearchReply>(`/api/search?${new URLSearchParams({ q: topic })}`)
    expect(reply.papers.length).toBeGreaterThan(5)
  }
})

test('the filters and the links of a search work', async () => {
  const recent = await ask<SearchReply>('/api/search?q=sleep&year_from=2020&sort=cited')
  const cited = recent.papers.map((one) => one.cited_by_count!)
  expect(recent.papers.every((one) => one.year! >= 2020)).toBe(true)
  expect(cited).toEqual(cited.toSorted((a, b) => b - a))

  const { doi, id } = samples.papers[0]
  const link = await ask<SearchReply>(`/api/search?q=https://doi.org/${doi}`)
  expect(link.papers.map((one) => one.id)).toEqual([id])
  await expect(ask('/api/search?q=medieval+poetry')).rejects.toThrow('not_in_demo')
})

test('comparing some of the papers counts only those papers', async () => {
  const all = samples.comparison.result
  const ids = all.papers.slice(0, 2).map((one) => one.id)
  const { result } = await ask<Comparison>('/api/comparisons', 'POST', { paper_ids: ids })
  expect(result.papers.map((one) => one.id)).toEqual(ids)
  const mentions = Object.values(result.topics).flatMap((items) => items.map((one) => one.mentions))
  expect(mentions.every((some) => some.length > 0 && some.length <= 2)).toBe(true)
  expect(mentions.flat().every((one) => ids.includes(one.paper_id))).toBe(true)
})

test('the demo says so when it has no recorded answer', async () => {
  const withProfile = samples.comparison.result.papers[0].id
  const without = samples.topics['protein folding'][0]
  await expect(ask(`/api/papers/${without}/profile`, 'POST')).rejects.toThrow('not_in_demo')
  await expect(
    ask(`/api/papers/${withProfile}/questions`, 'POST', { text: 'Who paid for this?' }),
  ).rejects.toThrow('not_in_demo')
  await expect(ask(`/api/papers/${without}/pdf`, 'PUT')).rejects.toThrow('not_in_demo')
  await expect(ask('/api/something-new')).rejects.toThrow('not_in_demo')
})

test('a removed paper loses what the visitor made, and can come back', async () => {
  const { id } = (await ask<Paper[]>('/api/papers')).find((one) => !one.is_listed)!
  await ask(`/api/papers/${id}/saved`, 'DELETE')
  expect((await ask<Paper[]>('/api/papers')).some((one) => one.id === id)).toBe(false)
  expect((await ask<ProfileReply>(`/api/papers/${id}/profile`)).profile).toBeNull()

  const again = await ask<ProfileReply>(`/api/papers/${id}/profile`, 'POST')
  expect(again.paper).toMatchObject({ is_saved: true, has_profile: true, tags: [] })
})

test('the profile of a sample opens in the real page', async () => {
  const { id, title } = samples.comparison.result.papers[0]
  window.location.hash = `#paper/${id}`
  render(<App />)
  await screen.findByRole('heading', { name: 'Methodology' })
  expect(screen.getAllByText(title).length).toBeGreaterThan(0)

  const chip = samples.profiles[id].questions[1].text
  fireEvent.click(screen.getByRole('button', { name: chip }))
  await screen.findByRole('heading', { name: chip })
})

test('a visitor can compare the papers on the list', async () => {
  window.location.hash = '#compare'
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Compare 3 papers' }))
  await waitFor(() => expect(window.location.hash).toMatch(/^#comparison\//))
  fireEvent.click(await screen.findByRole('button', { name: 'Show the counts as charts' }))
  const heading = await screen.findByRole('heading', { name: 'What these 3 papers share' })
  expect(within(heading.parentElement!).getAllByText(/Long Short-Term Memory/).length).toBeGreaterThan(0)
})

test('a visitor can save a possible gap and find it in My papers', async () => {
  window.location.hash = '#gaps'
  render(<App />)
  const [save] = await screen.findAllByRole('button', { name: /^Save for later: / })
  const title = save.getAttribute('aria-label')!.replace('Save for later: ', '')
  fireEvent.click(save)
  await screen.findByRole('button', { name: `Save for later: ${title}`, pressed: true })

  window.location.hash = '#my-papers'
  fireEvent.click(await screen.findByRole('button', { name: 'Saved gaps' }))
  expect(await screen.findByRole('heading', { name: title })).toBeTruthy()
})

test('the quotes on the first pages are really in the text of the paper', async () => {
  const texts = await loadTexts()
  for (const [id, { profile }] of Object.entries(samples.profiles)) {
    const first = letters(texts[id].pages.flatMap((page) => page.paragraphs).join(''))
    const quotes = Object.values(profile.answers)
      .flatMap((answer) => answer.quotes)
      .filter((quote) => quote.page !== null && quote.page < texts[id].pages.length)
    expect(quotes.length).toBeGreaterThan(0)
    // A page break can put a footnote inside a sentence, so we look at its beginning.
    for (const quote of quotes) expect(first).toContain(letters(quote.text).slice(0, 40))
  }
})

test('the recorded trends open, and another topic says that it is missing', async () => {
  const { report } = await loadTrends()
  const topic = { words: report.words, field: null, years: 10 }
  expect((await ask<TrendReport>('/api/trends', 'POST', topic)).id).toBe(report.id)
  await expect(ask('/api/trends', 'POST', { ...topic, words: 'tea' })).rejects.toThrow('not_in_demo')

  // The welcome box links to this address.
  window.location.hash = '#trends/1'
  render(<App />)
  await screen.findByRole('heading', { name: `Trends in “${report.words}”` })
})

test('says that the demo cannot search by meaning', async () => {
  await expect(ask('/api/search?q=sleep&by=meaning')).rejects.toThrow('not_in_demo')
})

const [{ id: samplePaper }] = samples.comparison.result.papers

test.each([
  [`#paper/${samplePaper}`, 'Download', 2],
  [`#comparison/${samples.comparison.id}`, 'Download', 3],
  ['#my-papers', /^Download my notes/, 2],
  ['#trends/1', 'Download', 2],
])('%s has a download', async (address, name, count) => {
  window.location.hash = address
  render(<App />)
  // A paper lies over the page before it, which jsdom still counts although nobody can use it.
  const button = await waitFor(() => {
    const [usable] = screen
      .getAllByRole('button', { name })
      .filter((one) => !one.closest('[inert]'))
    expect(usable).toBeTruthy()
    return usable
  })
  fireEvent.click(button)
  expect(screen.getAllByRole('button', { name: /^(Word|PDF|Excel)$/ })).toHaveLength(count)
})
