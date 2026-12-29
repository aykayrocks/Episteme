import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadAccount } from './account.ts'
import { savePaper } from './api.ts'
import { Questions } from './Questions.tsx'
import { SettingsPage } from './SettingsPage.tsx'
import { goToSignIn, leaveForGoogle, noteSearch, takeSearch } from './signIn.ts'
import { SignInPage } from './SignInPage.tsx'
import { EMPTY_FORM } from './searchForm.ts'

const OUT = { is_online: true, is_signed_in: false, name: '', email: '', has_drive: false, contact: '', tries_left: 0 }
const ANN = {
  is_online: true,
  is_signed_in: true,
  name: 'Ann',
  email: 'ann@example.com',
  has_drive: true,
  contact: 'help@episteme.example',
  tries_left: 0,
}

let account: typeof OUT
let sent: string[]
let isFailing: boolean
let hasKey: boolean
let asked: string[]

beforeEach(async () => {
  account = OUT
  sent = []
  isFailing = false
  hasKey = false
  asked = []
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const method = options?.method ?? 'GET'
    asked.push(address)
    if (method !== 'GET') sent.push(`${method} ${address}`)
    if (address === '/api/account' && method === 'GET') return Promise.resolve(Response.json(account))
    if (address === '/api/account') {
      return Promise.resolve(
        isFailing
          ? Response.json({ detail: { code: 'x', message: 'It did not work.' } }, { status: 500 })
          : Response.json({ is_google_done: true }),
      )
    }
    if (method === 'PUT') {
      const detail = { code: 'sign_in', message: 'Sign in with Google first. It is free.' }
      return Promise.resolve(Response.json({ detail }, { status: 401 }))
    }
    return Promise.resolve(Response.json({ saved: hasKey, on: false }))
  })
  window.location.hash = ''
  sessionStorage.clear()
})

afterEach(async () => {
  cleanup()
  account = { ...OUT, is_online: false }
  await loadAccount()
  vi.unstubAllGlobals()
})

test('saving without an account leads to Google and back to the same place', async () => {
  window.location.hash = '#paper/12'

  await expect(savePaper(12)).rejects.toThrow('Sign in with Google first')

  expect(window.location.hash).toBe('#sign-up')
  render(<SignInPage />)
  const link = screen.getByRole('link', { name: 'Sign in with Google' })
  expect(link.getAttribute('href')).toBe('/api/sign-in?back=%23paper%2F12')

  // Pressing it twice does not make the sign-in page the place to come back to.
  goToSignIn()
  cleanup()
  render(<SignInPage isNew />)
  const other = screen.getByRole('link', { name: 'Continue with Google' })
  expect(other.getAttribute('href')).toBe('/api/sign-in?back=%23paper%2F12')
})

test('says goodbye after the account is deleted', async () => {
  await loadAccount()
  render(<SignInPage news="deleted" />)
  expect(screen.getByRole('status').textContent).toContain('is deleted')
  expect(screen.queryByText(/where you left them/)).toBeNull()
})

test('the last search is kept once', () => {
  noteSearch({ ...EMPTY_FORM, words: 'sleep' })
  leaveForGoogle()
  expect(takeSearch()?.words).toBe('sleep')
  expect(takeSearch()).toBeNull()
})

test('a visitor sees how to sign in, and no keys', async () => {
  await loadAccount()
  render(<SettingsPage />)
  expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Keys' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull()
})

test('on a laptop there is nothing about accounts', async () => {
  account = { ...OUT, is_online: false }
  await loadAccount()
  render(<SettingsPage />)
  expect(screen.queryByRole('heading', { name: 'Account' })).toBeNull()
  expect(screen.getByText('(Your keys stay in this computer’s password store.)')).toBeTruthy()
  await screen.findByRole('button', { name: 'Add Gemini key' })
})

test('shows who is signed in and whether Drive is connected', async () => {
  account = { ...ANN, has_drive: false }
  await loadAccount()
  render(<SettingsPage news="other-account" />)
  expect(screen.getByText('Ann')).toBeTruthy()
  expect(screen.getByText(/They stay locked in this browser/)).toBeTruthy()
  expect(screen.getByText('Not connected')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Connect Google Drive' })).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toContain('another Google account')
  await screen.findByRole('button', { name: 'Add Gemini key' })
})

test('asks before it deletes the account, and the safe answer has the focus', async () => {
  account = ANN
  await loadAccount()
  render(<SettingsPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
  expect(sent).toEqual([])
  const keep = screen.getByRole('button', { name: 'Keep my account' })
  expect(document.activeElement).toBe(keep)

  fireEvent.click(keep)
  const again = screen.getByRole('button', { name: 'Delete my account' })
  expect(document.activeElement).toBe(again)
  expect(sent).toEqual([])

  isFailing = true
  fireEvent.click(again)
  fireEvent.click(screen.getByRole('button', { name: 'Yes, delete it' }))
  expect((await screen.findByRole('alert')).textContent).toBe('It did not work.')
  expect(sent).toEqual(['DELETE /api/account'])
})

test('asks about Google Drive and then a Gemini key right after signing in, and only then', async () => {
  account = { ...ANN, has_drive: false }
  await loadAccount()
  render(<Questions />)
  // Somebody who opens Episteme on another day is not asked.
  expect(screen.queryByRole('dialog')).toBeNull()
  cleanup()

  leaveForGoogle()
  render(<Questions />)
  const link = screen.getByRole('link', { name: 'Connect Google Drive' })
  expect(link.getAttribute('href')).toContain('to=connect_drive')
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }))

  expect(await screen.findByRole('heading', { name: 'Add your free Gemini key?' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  cleanup()
  render(<Questions />)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('asks for a Gemini key alone if Google Drive is connected', async () => {
  account = ANN
  await loadAccount()
  leaveForGoogle()
  render(<Questions />)
  fireEvent.click(await screen.findByRole('button', { name: 'Add a key' }))
  expect(screen.getByLabelText('Gemini key')).toBeTruthy()
})

test('does not ask for a key that is there, or after a trip for Google Drive only', async () => {
  account = ANN
  await loadAccount()
  hasKey = true
  leaveForGoogle()
  render(<Questions />)
  await vi.waitFor(() => expect(asked).toContain('/api/keys/gemini'))
  await Promise.resolve()
  expect(screen.queryByRole('dialog')).toBeNull()
  cleanup()

  hasKey = false
  asked = []
  leaveForGoogle('drive')
  render(<Questions />)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(asked).toEqual([])
})
