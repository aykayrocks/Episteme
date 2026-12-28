import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadAccount } from './account.ts'
import { LibraryProvider } from './LibraryProvider.tsx'
import { PaperPage } from './PaperPage.tsx'
import { PrivacyPage } from './PrivacyPage.tsx'

const ANN = {
  is_online: true,
  is_signed_in: true,
  name: 'Ann',
  email: 'ann@example.com',
  has_drive: true,
  contact: 'help@episteme.example',
  tries_left: 2,
}
const paper = {
  id: 7,
  title: 'Sleep and memory',
  authors: [],
  cited_by_count: null,
  abstract: 'We asked students.',
  full_text: 'online',
  collection_ids: [],
  notes: [],
  tags: [],
  field_ids: [],
}
const nothing = { state: 'not_stated', text: '', quotes: [] }

let account: typeof ANN
let knowsRules: boolean
let isDayOver: boolean
let questions: object[]
let sent: string[]

beforeEach(async () => {
  account = ANN
  knowsRules = false
  isDayOver = false
  questions = []
  sent = []
  const refuse = (status: number, code: string, message: string) =>
    Promise.resolve(Response.json({ detail: { code, message } }, { status }))
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const method = options?.method ?? 'GET'
    if (method !== 'GET') sent.push(`${method} ${address}`)
    if (address === '/api/account') return Promise.resolve(Response.json(account))
    if (address === '/api/tries/rules') {
      knowsRules = true
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    if (method === 'POST') {
      if (account.tries_left === 0) return refuse(400, 'tries_used', 'You have used your 2 free tries.')
      if (!knowsRules) return refuse(409, 'try_rules', 'Read the rules first.')
      if (isDayOver) return refuse(429, 'tries_over', 'Today’s free tries are used up.')
      account = { ...account, tries_left: account.tries_left - 1 }
      questions = [{ text: 'Why?', answer: nothing, source: { kind: 'abstract', is_partial: false } }]
    }
    if (address.startsWith('/api/papers/7')) {
      return Promise.resolve(Response.json({ paper, profile: null, questions, is_outdated: false }))
    }
    if (address.startsWith('/api/keys')) return Promise.resolve(Response.json({ saved: false }))
    return Promise.resolve(Response.json([]))
  })
  await loadAccount()
})

afterEach(async () => {
  cleanup()
  account = { ...ANN, is_online: false, is_signed_in: false, tries_left: 0 }
  await loadAccount()
  vi.unstubAllGlobals()
})

async function askSomething() {
  render(
    <LibraryProvider>
      <PaperPage paperId={7} />
    </LibraryProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /make the profile/i }))
}

test('shows the rules before the first free try, then goes on by itself', async () => {
  await askSomething()

  const use = await screen.findByRole<HTMLButtonElement>('button', { name: 'Use a free try' })
  expect(use.disabled).toBe(true)
  expect(screen.getByText(/people at Google may read it/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText(/I am 18 or older/))
  fireEvent.click(use)

  expect((await screen.findAllByText(/your last free try/)).length).toBeGreaterThan(0)
  expect(sent).toEqual([
    'POST /api/papers/7/profile',
    'PUT /api/tries/rules',
    'POST /api/papers/7/profile',
  ])
  expect(screen.queryByText('Before your first free try')).toBeNull()
})

test('somebody can add their own key instead', async () => {
  await askSomething()
  fireEvent.click(await screen.findByRole('button', { name: 'Add my own free key instead' }))
  expect(screen.getByLabelText('Gemini key')).toBeTruthy()
  expect(sent).toEqual(['POST /api/papers/7/profile'])
})

test('asks for a key when the tries are used up, for this person or for today', async () => {
  knowsRules = true
  isDayOver = true
  await askSomething()
  expect(await screen.findByText(/Today’s free tries are used up/)).toBeTruthy()
  expect(screen.getByLabelText('Gemini key')).toBeTruthy()

  cleanup()
  account = { ...ANN, tries_left: 0 }
  await loadAccount()
  await askSomething()
  expect(await screen.findByText(/You have used your 2 free tries/)).toBeTruthy()
  expect(screen.queryByText(/uses 1 of your/)).toBeNull()
})

test('the privacy page says where to write, and is short on a laptop', async () => {
  render(<PrivacyPage />)
  const link = screen.getByRole('link', { name: 'help@episteme.example' })
  expect(link.getAttribute('href')).toBe('mailto:help@episteme.example')

  cleanup()
  account = { ...ANN, is_online: false }
  await loadAccount()
  render(<PrivacyPage />)
  expect(screen.getByText(/runs on your own computer/)).toBeTruthy()
})
