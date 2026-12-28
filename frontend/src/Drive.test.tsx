import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadAccount } from './account.ts'
import { AddPdfButton } from './AddPdfButton.tsx'
import { Quotes } from './AnswerText.tsx'
import { givePdfTo, keepPdf } from './pdfs.ts'
import { PdfPage } from './PdfPage.tsx'

const ANN = {
  is_online: true,
  is_signed_in: true,
  name: 'Ann',
  email: 'ann@example.com',
  has_drive: true,
  contact: 'help@episteme.example',
  tries_left: 0,
}
const FILES = 'https://www.googleapis.com/drive/v3/files'
const SEND_HERE = 'https://www.googleapis.com/upload/drive/v3/files?upload_id=1'
const FINGERPRINT = 'a'.repeat(64)

type Asked = { address: string; method: string; headers: Record<string, string>; body: unknown }

let account = ANN
let asked: Asked[]
let answers: Record<string, () => Response>

const refuse = (status: number, code: string, message: string) =>
  Response.json({ detail: { code, message } }, { status })
const googleSaysNo = (status: number, reason: string) =>
  Response.json({ error: { errors: [{ reason }] } }, { status })
const pdf = new File(['%PDF-1.4 sleep'], 'sleep.pdf', { type: 'application/pdf' })

beforeEach(async () => {
  account = ANN
  asked = []
  answers = {
    'POST /api/drive/pass': () =>
      Response.json({ token: 'pass', picker_key: 'key', project: '12' }),
    'POST /api/drive/room': () =>
      Response.json({ token: 'pass', folder_id: 'folder', drive_id: null }),
    'POST /api/drive/uploads': () => Response.json({ recognised: true }),
    'PUT /api/drive/papers/7/pdf': () => Response.json({ id: 7 }),
    'GET /api/drive/papers/7/pdf': () => Response.json({ title: 'Sleep', drive_id: 'file-1' }),
    [`POST ${SEND_HERE.split('?')[0]}`]: () =>
      new Response('{}', { headers: { Location: SEND_HERE } }),
    [`PUT ${SEND_HERE.split('?')[0]}`]: () => Response.json({ id: 'file-9' }),
    [`GET ${FILES}/file-1`]: () => new Response('%PDF-1.4'),
  }
  vi.stubGlobal('fetch', (address: string, options: RequestInit = {}) => {
    const method = options.method ?? 'GET'
    if (address === '/api/account') return Promise.resolve(Response.json(account))
    const headers = options.headers as Record<string, string>
    asked.push({ address, method, headers, body: options.body })
    return Promise.resolve(answers[`${method} ${address.split('?')[0]}`]())
  })
  vi.stubGlobal('crypto', {
    subtle: { digest: () => Promise.resolve(new Uint8Array(32).fill(0xaa).buffer) },
  })
  URL.createObjectURL = vi.fn(() => 'blob:pdf')
  URL.revokeObjectURL = vi.fn()
  window.location.hash = ''
  await loadAccount()
})

afterEach(async () => {
  cleanup()
  account = { ...ANN, is_online: false }
  await loadAccount()
  vi.unstubAllGlobals()
  delete window.google
  delete window.gapi
})

const sent = (address: string) =>
  JSON.parse(asked.find((one) => one.address === address)!.body as string) as unknown

test('a PDF goes from the browser to Drive, and the backend only hears its number', async () => {
  await keepPdf(pdf, 'comparison_list')

  expect(sent('/api/drive/room')).toEqual({ file_hash: FINGERPRINT })
  const [start, end] = asked.filter((one) => one.address.includes('googleapis'))
  expect(JSON.parse(start.body as string)).toEqual({
    name: 'sleep.pdf',
    parents: ['folder'],
    appProperties: { sha256: FINGERPRINT },
  })
  expect(start.headers.Authorization).toBe('Bearer pass')
  expect(end.body).toBe(pdf)
  expect(sent('/api/drive/uploads')).toEqual({
    drive_id: 'file-9',
    is_new: true,
    to: 'comparison_list',
  })
})

test('a PDF that is there already is not sent again', async () => {
  answers['POST /api/drive/room'] = () =>
    Response.json({ token: 'pass', folder_id: 'folder', drive_id: 'file-1' })

  await givePdfTo(7, pdf, true)

  expect(asked.some((one) => one.address.includes('googleapis'))).toBe(false)
  expect(sent('/api/drive/papers/7/pdf')).toEqual({
    drive_id: 'file-1',
    is_new: false,
    is_sure: true,
  })
})

test('explains a full Drive, and refuses other files before they go anywhere', async () => {
  await expect(keepPdf(new File(['hello'], 'a.pdf'), 'my_papers')).rejects.toThrow('not a PDF')
  expect(asked).toEqual([])

  answers[`POST ${SEND_HERE.split('?')[0]}`] = () => googleSaysNo(403, 'storageQuotaExceeded')
  await expect(keepPdf(pdf, 'my_papers')).rejects.toThrow('Your Google Drive is full')
  expect(asked.some((one) => one.address === '/api/drive/uploads')).toBe(false)
})

/** Google's own window, in which somebody picks a file or closes it. */
function standInForPicker(picked: { action: string; docs?: { id: string; name: string }[] }) {
  const said: Record<string, string> = {}
  class PickerBuilder {
    tell: (reply: typeof picked) => void = () => undefined
    addView = () => this
    setOAuthToken = (token: string) => this.note({ token })
    setDeveloperKey = (key: string) => this.note({ key })
    setAppId = (project: string) => this.note({ project })
    setCallback = (tell: (reply: typeof picked) => void) => {
      this.tell = tell
      return this
    }
    build = () => ({ setVisible: () => this.tell(picked) })
    note(more: Record<string, string>) {
      Object.assign(said, more)
      return this
    }
  }
  class DocsView {
    setMimeTypes = () => this
    setIncludeFolders = () => this
  }
  window.gapi = {
    load: (_, { callback }) => {
      const picker = {
        PickerBuilder,
        DocsView,
        ViewId: { DOCS: 'all' },
        Action: { PICKED: 'picked', CANCEL: 'cancel' },
      }
      window.google = { picker }
      callback()
    },
  }
  return said
}

test('picks a PDF from Drive', async () => {
  const said = standInForPicker({ action: 'picked', docs: [{ id: 'file-1', name: 'mine.pdf' }] })
  const onChoose = vi.fn()
  render(<AddPdfButton name="Add a PDF" onChoose={onChoose} />)

  fireEvent.click(screen.getByRole('button', { name: 'Add a PDF' }))
  fireEvent.click(screen.getByRole('button', { name: 'From your Google Drive' }))

  await waitFor(() => expect(onChoose).toHaveBeenCalledWith({ driveId: 'file-1', name: 'mine.pdf' }))
  expect(said).toEqual({ token: 'pass', key: 'key', project: '12' })
  expect(screen.queryByRole('dialog')).toBeNull()

  await keepPdf({ driveId: 'file-1', name: 'mine.pdf' }, 'my_papers')
  expect(sent('/api/drive/uploads')).toEqual({ drive_id: 'file-1', is_new: false, to: 'my_papers' })
})

test('closing Google’s window changes nothing', async () => {
  standInForPicker({ action: 'cancel' })
  const onChoose = vi.fn()
  render(<AddPdfButton name="Add a PDF" onChoose={onChoose} />)
  const button = screen.getByRole('button', { name: 'Add a PDF' }) as HTMLButtonElement

  fireEvent.click(button)
  fireEvent.click(screen.getByRole('button', { name: 'From your Google Drive' }))

  await waitFor(() => expect(button.disabled).toBe(false))
  expect(onChoose).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('offers to connect Drive when Google no longer lets us in', async () => {
  standInForPicker({ action: 'cancel' })
  account = { ...ANN, has_drive: false }
  answers['POST /api/drive/pass'] = () => refuse(409, 'no_drive', 'Connect your Google Drive first.')
  window.location.hash = '#paper/7'
  render(<AddPdfButton name="Add a PDF" onChoose={vi.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: 'Add a PDF' }))
  fireEvent.click(screen.getByRole('button', { name: 'From your Google Drive' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Connect your Google Drive')

  fireEvent.click(screen.getByRole('button', { name: 'Add a PDF' }))
  const link = screen.getByRole('link', { name: 'Connect Google Drive' })
  expect(link.getAttribute('href')).toBe('/api/sign-in?to=connect_drive&back=%23paper%2F7')
  expect(screen.queryByRole('button', { name: 'From this device' })).toBeNull()
})

test('a visitor signs in first', async () => {
  account = { ...ANN, is_signed_in: false, has_drive: false }
  await loadAccount()
  render(<AddPdfButton name="Add a PDF" onChoose={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Add a PDF' }))
  expect(window.location.hash).toBe('#sign-up')
})

test('a quote opens its page of the PDF from Drive', async () => {
  render(<Quotes quotes={[{ text: 'We slept.', page: 3, section: '' }]} pdfOf={7} />)
  expect(screen.getByRole('link').getAttribute('href')).toBe('#pdf/7/3')
  cleanup()

  render(<PdfPage paperId={7} page={3} />)

  expect((await screen.findByTitle('Sleep')).getAttribute('src')).toBe('blob:pdf#page=3')
  const link = screen.getByRole('link', { name: 'Open it in Google Drive' })
  expect(link.getAttribute('href')).toBe('https://drive.google.com/file/d/file-1/view')
  cleanup()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf')
})

test('says so when the PDF is gone from Drive', async () => {
  answers[`GET ${FILES}/file-1`] = () => googleSaysNo(404, 'notFound')
  render(<PdfPage paperId={7} />)
  expect((await screen.findByRole('alert')).textContent).toContain('no longer in your Google Drive')
  expect(screen.getByRole('link', { name: 'Go to this paper' })).toBeTruthy()
})
