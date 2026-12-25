import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { TextPage } from './TextPage.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function answerWith(pages: unknown[], pageCount = pages.length) {
  const reply = { title: 'Clean air', page_count: pageCount, pages }
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(reply)))
}

test('shows the text before and after cleaning', async () => {
  answerWith([{ number: 1, before: 'The ob-\njective', paragraphs: ['The objective'] }], 300)
  render(<TextPage paperId={1} />)

  expect(await screen.findByText('The objective')).toBeTruthy()
  expect(screen.getByText('Page 1')).toBeTruthy()
  expect(screen.getByText('This shows the first 1 of 300 pages.')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Before cleaning' }))
  expect(screen.queryByText('The objective')).toBeNull()
  expect(screen.getByText(/ob-\s+jective/)).toBeTruthy()
})

test('says on which pages a symbol could not be read', async () => {
  answerWith([
    { number: 1, before: '', paragraphs: ['We used 20 \ufffdM of it.'] },
    { number: 2, before: '', paragraphs: ['Nothing is wrong here.'] },
  ])
  render(<TextPage paperId={1} />)

  expect(await screen.findByText(/They show as \ufffd on page 1\./)).toBeTruthy()
})

test('explains a scanned PDF', async () => {
  answerWith([{ number: 1, before: '', paragraphs: [] }])
  render(<TextPage paperId={1} />)

  expect(await screen.findByText(/It may be a scan/)).toBeTruthy()
})
