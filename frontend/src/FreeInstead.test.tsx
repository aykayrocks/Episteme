import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Paper } from './api.ts'
import { FreeInstead } from './FreeInstead.tsx'
import { rememberResults } from './lastResults.ts'

const make = (id: number, title: string, details: Partial<Paper> = {}) =>
  ({ id, title, authors: [], year: 2024, is_retracted: false, full_text: 'online', ...details }) as Paper

const locked = make(1, 'Locked', { full_text: 'none' })
const titles = () => screen.queryAllByRole('link').map((one) => one.textContent)

afterEach(() => {
  cleanup()
  rememberResults([])
  vi.unstubAllGlobals()
})

test('offers free papers from the same search without a new one', () => {
  const ask = vi.fn()
  vi.stubGlobal('fetch', ask)
  rememberResults([
    make(2, 'First'),
    locked,
    make(3, 'Also locked', { full_text: 'refused' }),
    make(4, 'Withdrawn', { is_retracted: true }),
    make(5, 'Second'),
    make(6, 'Third'),
    make(7, 'Fourth'),
  ])
  render(<FreeInstead paper={locked} />)

  expect(titles()).toEqual(['First', 'Second', 'Third'])
  expect(ask).not.toHaveBeenCalled()
})

test('does not offer papers from a search that has nothing to do with this one', () => {
  rememberResults([make(2, 'Volcanoes')])
  render(<FreeInstead paper={locked} />)

  expect(titles()).toEqual([])
  expect(screen.getByRole('button', { name: 'Find similar free papers' })).toBeTruthy()
})

test('finds similar papers when the user asks, and none twice', async () => {
  rememberResults([locked, make(2, 'First')])
  const found = [make(2, 'First'), make(8, 'Close'), make(9, 'Closer')]
  const ask = vi.fn(() => Promise.resolve(Response.json(found)))
  vi.stubGlobal('fetch', ask)
  render(<FreeInstead paper={locked} />)

  const button = screen.getByRole('button', { name: 'Find similar free papers' })
  button.focus()
  fireEvent.click(button)

  expect(await screen.findByText('Closest in meaning to this paper')).toBeTruthy()
  expect(titles()).toEqual(['First', 'Close', 'Closer'])
  // The button is gone, so the focus must not get lost.
  await waitFor(() =>
    expect(document.activeElement?.textContent).toBe('Closest in meaning to this paper'),
  )
  expect(ask).toHaveBeenCalledOnce()
})

test('says when there are none, and when something went wrong', async () => {
  const detail = { code: 'source_problem', message: 'OpenAlex has a problem right now.' }
  const answers = [Response.json({ detail }, { status: 502 }), Response.json([])]
  vi.stubGlobal('fetch', () => Promise.resolve(answers.shift()))
  render(<FreeInstead paper={locked} />)
  const button = screen.getByRole('button', { name: 'Find similar free papers' })

  fireEvent.click(button)
  expect(await screen.findByText('OpenAlex has a problem right now.')).toBeTruthy()
  fireEvent.click(button)

  expect(await screen.findByText(/found no other free papers/)).toBeTruthy()
})
