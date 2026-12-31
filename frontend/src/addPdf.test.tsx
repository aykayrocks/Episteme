import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadAccount } from './account.ts'
import { AddPdfButton } from './AddPdfButton.tsx'
import { Quotes } from './AnswerText.tsx'
import { addPdf, uploadPdf } from './api.ts'
import { TextPage } from './TextPage.tsx'

const ANN = {
  is_online: true,
  is_signed_in: true,
  name: 'Ann',
  email: 'ann@example.com',
  contact: 'help@episteme.example',
  tries_left: 0,
}
const MB = 1024 * 1024

let account = ANN
let sent: { address: string; type: string; body: Blob | undefined }[]
let isBroken: boolean

const makeFile = (size: number, start = '%PDF-1.4') =>
  new File([start, new Uint8Array(size - start.length)], 'sleep.pdf')

beforeEach(async () => {
  account = ANN
  sent = []
  isBroken = false
  vi.stubGlobal('fetch', (address: string, options: RequestInit = {}) => {
    if (address === '/api/account') return Promise.resolve(Response.json(account))
    if (address === '/api/uploads/7/text') {
      const pages = [1, 2, 3].map((number) => ({ number, before: '', paragraphs: [`Text ${number}`] }))
      return Promise.resolve(Response.json({ title: 'Sleep', page_count: 3, pages }))
    }
    const type = (options.headers as Record<string, string>)['Content-Type']
    sent.push({ address, type, body: options.body as Blob | undefined })
    if (isBroken) {
      const detail = { code: 'too_large', message: 'This piece is too large.' }
      return Promise.resolve(Response.json({ detail }, { status: 413 }))
    }
    if (address.startsWith('/api/upload-pieces')) {
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    return Promise.resolve(Response.json({ recognised: true }))
  })
  window.location.hash = ''
  await loadAccount()
})

afterEach(async () => {
  cleanup()
  account = { ...ANN, is_online: false }
  await loadAccount()
  vi.unstubAllGlobals()
})

test('a normal PDF goes in one request', async () => {
  const pdf = makeFile(4 * MB)
  await uploadPdf(pdf, 'comparison_list')
  expect(sent).toEqual([
    {
      address: '/api/uploads?name=sleep.pdf&to=comparison_list',
      type: 'application/pdf',
      body: pdf,
    },
  ])
})

test('a large PDF goes in pieces that the website accepts', async () => {
  const pdf = makeFile(9 * MB)
  await addPdf(7, pdf, true)

  const pieces = sent.slice(0, -1)
  expect(pieces.map((one) => one.body?.size)).toEqual([4 * MB, 4 * MB, MB])
  const ticket = pieces[0].address.split('/')[3]
  expect(pieces.map((one) => one.address)).toEqual(
    [0, 1, 2].map((number) => `/api/upload-pieces/${ticket}/${number}`),
  )
  expect(sent.at(-1)).toEqual({
    address: `/api/papers/7/pdf?name=sleep.pdf&is_sure=true&ticket=${ticket}&count=3`,
    type: 'application/pdf',
    body: undefined,
  })
})

test('on a laptop, a large PDF goes in one request', async () => {
  account = { ...ANN, is_online: false }
  await loadAccount()
  await uploadPdf(makeFile(9 * MB), 'my_papers')
  expect(sent).toHaveLength(1)
})

test('stops at the first piece that is refused, and sends no other files in pieces', async () => {
  await expect(uploadPdf(makeFile(5 * MB, 'hello'), 'my_papers')).rejects.toThrow('not a PDF')
  await expect(uploadPdf(makeFile(51 * MB), 'my_papers')).rejects.toThrow('larger than 50 MB')
  expect(sent).toEqual([])
  isBroken = true
  await expect(uploadPdf(makeFile(9 * MB), 'my_papers')).rejects.toThrow('This piece is too large')
  expect(sent).toHaveLength(1)
})

test('gives the chosen file, and a visitor signs in first', async () => {
  const onChoose = vi.fn()
  const pdf = makeFile(10)
  const { unmount } = render(<AddPdfButton name="Add a PDF" onChoose={onChoose} />)
  const input = screen.getByLabelText('PDF of this paper')
  const open = vi.spyOn(input, 'click')
  fireEvent.click(screen.getByRole('button', { name: 'Add a PDF' }))
  expect(open).toHaveBeenCalled()
  fireEvent.change(input, { target: { files: [pdf] } })
  expect(onChoose).toHaveBeenCalledWith(pdf)
  unmount()

  account = { ...ANN, is_signed_in: false }
  await loadAccount()
  render(<AddPdfButton name="Add a PDF" onChoose={onChoose} />)
  fireEvent.click(screen.getByRole('button', { name: 'Add a PDF' }))
  expect(window.location.hash).toBe('#sign-up')
})

test('on the website, a quote opens the text of its page', async () => {
  render(<Quotes quotes={[{ text: 'We slept.', page: 3, section: '' }]} pdfOf={7} />)
  expect(screen.getByRole('link').getAttribute('href')).toBe('#text/7/3')
  cleanup()

  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  render(<TextPage paperId={7} page={3} />)
  const section = await screen.findByRole('region', { name: 'Page 3' })
  // It scrolls just after the text is there.
  await waitFor(() => expect(document.activeElement).toBe(section))
  expect(scroll.mock.contexts).toEqual([section])
  expect(screen.getByText(/keeps only the text of a PDF/)).toBeTruthy()
})
