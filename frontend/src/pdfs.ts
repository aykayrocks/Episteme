import { loadAccount, readAccount, useAccount } from './account.ts'
import {
  addDrivePdf,
  addPdf,
  findDrivePdf,
  getDrivePass,
  makeDriveRoom,
  Problem,
  TOO_LARGE,
  LARGEST_PDF,
  uploadDrivePdf,
  uploadPdf,
  type Paper,
  type UploadPlace,
  type UploadReply,
} from './api.ts'

/** A PDF that the user picked from their Google Drive. */
export type DrivePdf = { driveId: string; name: string }

/** A PDF on the user's computer, or one in their Google Drive. Both have a name. */
export type ChosenPdf = File | DrivePdf

const FILES = 'https://www.googleapis.com/drive/v3/files'
const NEW_FILES = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id'
const BUSY = ['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded']

/** Keep a PDF, either in My papers or only on the comparison list. */
export function keepPdf(pdf: ChosenPdf, to: UploadPlace): Promise<UploadReply> {
  if (!readAccount().is_online) return uploadPdf(pdf as File, to)
  return withDrive(async () => uploadDrivePdf(await placeInDrive(pdf), to))
}

/**
 * Add the user's own PDF to a paper. The backend refuses with the code "unsure" if the PDF looks
 * like another paper, unless the user is sure.
 */
export function givePdfTo(paperId: number, pdf: ChosenPdf, isSure: boolean): Promise<Paper> {
  if (!readAccount().is_online) return addPdf(paperId, pdf as File, isSure)
  return withDrive(async () => addDrivePdf(paperId, await placeInDrive(pdf), isSure))
}

/** Where the PDF of a paper opens. On the website, it has to come from Google Drive. */
export function usePdfAddress(): (paperId: number, page?: number) => string {
  const { is_online } = useAccount()
  return (paperId, page) =>
    is_online
      ? `#pdf/${paperId}${page ? `/${page}` : ''}`
      : `/api/uploads/${paperId}/pdf${page ? `#page=${page}` : ''}`
}

/** Get a PDF from Drive straight into the browser. */
export function readFromDrive(paperId: number) {
  return withDrive(async () => {
    const { title, drive_id } = await findDrivePdf(paperId)
    const { token } = await getDrivePass()
    const file = `${FILES}/${encodeURIComponent(drive_id)}?alt=media&supportsAllDrives=true`
    const reply = await askGoogle(file, token)
    // The type decides that the browser shows it as a PDF, and never runs it as a page.
    const pdf = new Blob([await reply.blob()], { type: 'application/pdf' })
    return { title, pdf, driveId: drive_id }
  })
}

/** Let the user pick a PDF in Google's own window. null means that they closed it. */
export function pickFromDrive(): Promise<DrivePdf | null> {
  return withDrive(async () => {
    const [pass] = await Promise.all([getDrivePass(), loadPicker()])
    const { PickerBuilder, DocsView, ViewId, Action } = window.google!.picker
    return new Promise((done) => {
      const view = new DocsView(ViewId.DOCS)
        .setMimeTypes('application/pdf')
        .setIncludeFolders(true)
      new PickerBuilder()
        .addView(view)
        .setOAuthToken(pass.token)
        .setDeveloperKey(pass.picker_key)
        .setAppId(pass.project)
        .setCallback(({ action, docs }) => {
          if (action === Action.PICKED && docs?.[0]) done({ driveId: docs[0].id, name: docs[0].name })
          if (action === Action.CANCEL) done(null)
        })
        .build()
        .setVisible(true)
    })
  })
}

async function placeInDrive(pdf: ChosenPdf): Promise<{ drive_id: string; is_new: boolean }> {
  if (!(pdf instanceof File)) return { drive_id: pdf.driveId, is_new: false }
  if (pdf.size > LARGEST_PDF) throw new Problem('too_large', TOO_LARGE)
  const start = await pdf.slice(0, 1024).text()
  if (!start.includes('%PDF-')) {
    throw new Problem('not_a_pdf', 'This file is not a PDF, or it is damaged.')
  }
  const hash = await fingerprint(pdf)
  const room = await makeDriveRoom(hash)
  // The same PDF is there already.
  if (room.drive_id) return { drive_id: room.drive_id, is_new: false }

  // Google first wants to know about the file. It then says where to send it.
  const reply = await askGoogle(NEW_FILES, room.token, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Upload-Content-Type': 'application/pdf',
      'X-Upload-Content-Length': String(pdf.size),
    },
    body: JSON.stringify({
      name: pdf.name,
      parents: [room.folder_id],
      appProperties: { sha256: hash },
    }),
  })
  const place = reply.headers.get('Location')
  if (!place) throw new Problem('drive', 'Google Drive did not say where to put the PDF. Try again.')
  const headers = { 'Content-Type': 'application/pdf' }
  const kept = await askGoogle(place, room.token, { method: 'PUT', headers, body: pdf })
  return { drive_id: ((await kept.json()) as { id: string }).id, is_new: true }
}

/** The same file always has the same fingerprint. The backend makes it in the same way. */
async function fingerprint(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** If it turns out that Drive is not connected any more, the page has to know. */
async function withDrive<Reply>(work: () => Promise<Reply>): Promise<Reply> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof Problem && error.code === 'no_drive') await loadAccount()
    throw error
  }
}

async function askGoogle(address: string, token: string, options: RequestInit = {}) {
  let reply: Response
  try {
    const headers = { ...options.headers, Authorization: `Bearer ${token}` }
    reply = await fetch(address, { ...options, headers })
  } catch {
    throw new Problem('drive', 'Google Drive does not answer. Check your internet connection.')
  }
  if (reply.ok) return reply
  const body = (await reply.json().catch(() => null)) as GoogleError | null
  throw explainGoogle(reply.status, body?.error?.errors?.[0]?.reason ?? '')
}

type GoogleError = { error?: { errors?: { reason?: string }[] } }

/** The backend says the same things in drive.py. */
function explainGoogle(status: number, reason: string): Problem {
  if (reason === 'storageQuotaExceeded') {
    return new Problem('drive_full', 'Your Google Drive is full. Make some room there, and try again.')
  }
  if (status === 404 || reason === 'appNotAuthorizedToFile') {
    const message = 'This PDF is no longer in your Google Drive. If you still have it, add it again.'
    return new Problem('file_gone', message)
  }
  if (status === 403 && !BUSY.includes(reason)) {
    const message = 'Google Drive does not let Episteme use this file. Its owner may not allow copies.'
    return new Problem('drive', message)
  }
  return new Problem('drive', 'Google Drive is busy or does not work right now. Try again in a minute.')
}

// The few parts of Google's window that we use.
// See https://developers.google.com/workspace/drive/picker/reference
type Picked = { action: string; docs?: { id: string; name: string }[] }
type View = { setMimeTypes(kinds: string): View; setIncludeFolders(yes: boolean): View }
type Builder = {
  addView(view: View): Builder
  setOAuthToken(token: string): Builder
  setDeveloperKey(key: string): Builder
  setAppId(project: string): Builder
  setCallback(tell: (picked: Picked) => void): Builder
  build(): { setVisible(yes: boolean): void }
}
type Picker = {
  PickerBuilder: new () => Builder
  DocsView: new (id: string) => View
  ViewId: { DOCS: string }
  Action: { PICKED: string; CANCEL: string }
}

declare global {
  interface Window {
    gapi?: { load(part: string, tell: { callback: () => void; onerror: () => void }): void }
    google?: { picker: Picker }
  }
}

/** Google's code is on the page only after somebody wants to pick a file. */
async function loadPicker(): Promise<void> {
  if (window.google?.picker) return
  try {
    if (!window.gapi) {
      await new Promise<void>((done, fail) => {
        const script = document.createElement('script')
        script.src = 'https://apis.google.com/js/api.js'
        script.onload = () => done()
        script.onerror = () => {
          script.remove()
          fail(new Error('no script'))
        }
        document.head.append(script)
      })
    }
    await new Promise<void>((done, fail) =>
      window.gapi!.load('picker', { callback: done, onerror: () => fail(new Error('no picker')) }),
    )
  } catch {
    const message = 'Google’s window for picking a file did not open. An ad blocker may have stopped it.'
    throw new Problem('drive', message)
  }
}
