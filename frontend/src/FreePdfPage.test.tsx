import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { FreePdfPage } from './FreePdfPage.tsx'

const known = 'https://journal.org/paper.pdf'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function answer(body: unknown, status = 200) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status })))
}

test('goes to the copy that works', async () => {
  answer({ title: 'Clean air', known, address: 'https://archive.org/copy.pdf' })
  const onFound = vi.fn()

  render(<FreePdfPage paperId={7} onFound={onFound} />)

  expect(screen.getByText('Opening the free PDF…')).toBeTruthy()
  await waitFor(() => expect(onFound).toHaveBeenCalledWith('https://archive.org/copy.pdf'))
  expect(fetch).toHaveBeenCalledWith('/api/papers/7/free-pdf', undefined)
})

test('names the website that is down when no copy works', async () => {
  answer({ title: 'Clean air', known, address: null })
  const onFound = vi.fn()

  render(<FreePdfPage paperId={7} onFound={onFound} />)

  expect((await screen.findByRole('alert')).textContent).toContain('journal.org')
  const link = screen.getByRole('link', { name: 'Try that website anyway' })
  expect(link.getAttribute('href')).toBe(known)
  expect(onFound).not.toHaveBeenCalled()
})

test('explains a paper that is gone', async () => {
  const message = 'This paper no longer exists. Search for it again.'
  answer({ detail: { code: 'not_found', message } }, 404)

  render(<FreePdfPage paperId={7} />)

  expect(await screen.findByText(message)).toBeTruthy()
})
