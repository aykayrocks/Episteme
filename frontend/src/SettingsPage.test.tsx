import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SettingsPage } from './SettingsPage.tsx'

let saved: Record<string, boolean>
let sent: string[]
let isGroqOn: boolean

beforeEach(() => {
  saved = { gemini: true, openalex: false, groq: false }
  sent = []
  isGroqOn = false
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const service = address.replace('/api/keys/', '')
    const method = options?.method ?? 'GET'
    if (address === '/api/settings/groq') {
      if (method === 'PUT') isGroqOn = true
      return Promise.resolve(Response.json({ on: isGroqOn }))
    }
    if (method !== 'GET') {
      saved[service] = method === 'PUT'
      sent.push(`${method} ${service} ${options?.body ?? ''}`.trim())
    }
    return Promise.resolve(Response.json({ saved: saved[service] }))
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('changes a key', async () => {
  render(<SettingsPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Change Gemini key' }))
  expect(screen.getByRole('heading', { name: 'Change your Gemini key' })).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Gemini key'), { target: { value: 'new-key' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await vi.waitFor(() => expect(screen.queryByLabelText('Gemini key')).toBeNull())
  expect(sent).toEqual(['PUT gemini {"key":"new-key"}'])
})

test('asks before it removes a key', async () => {
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('confirm', confirm)
  render(<SettingsPage />)
  const remove = await screen.findByRole('button', { name: 'Remove Gemini key' })

  fireEvent.click(remove)
  expect(sent).toEqual([])
  fireEvent.click(remove)

  expect(await screen.findByRole('button', { name: 'Add Gemini key' })).toBeTruthy()
  expect(sent).toEqual(['DELETE gemini'])
})

test('changes the look, and keeps it', async () => {
  render(<SettingsPage />)
  const look = screen.getByRole('combobox', { name: 'Look' })
  fireEvent.change(look, { target: { value: 'light' } })
  expect(document.documentElement.dataset.look).toBe('light')
  expect(localStorage.getItem('episteme-look')).toBe('light')

  fireEvent.change(look, { target: { value: 'device' } })
  expect(document.documentElement.dataset.look).toBeUndefined()
  await screen.findByRole('button', { name: 'Change Gemini key' })
})

test('offers a Groq key after the first Gemini key, and takes no for an answer', async () => {
  saved.gemini = false
  render(<SettingsPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Add Gemini key' }))
  fireEvent.change(screen.getByLabelText('Gemini key'), { target: { value: 'my-key' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('heading', { name: /Add a Groq key too\?/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Change Gemini key' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }))

  expect(screen.queryByLabelText('Groq key')).toBeNull()
  expect(screen.getByRole('button', { name: 'Add Groq key' })).toBeTruthy()
  expect(sent).toEqual(['PUT gemini {"key":"my-key"}'])
})

test('shows that the Groq key is added when it comes right after the Gemini key', async () => {
  saved.gemini = false
  render(<SettingsPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Add Gemini key' }))
  fireEvent.change(screen.getByLabelText('Gemini key'), { target: { value: 'my-key' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  fireEvent.change(await screen.findByLabelText('Groq key'), { target: { value: 'other' } })
  isGroqOn = true
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('button', { name: 'Remove Groq key' })).toBeTruthy()
  expect(sent).toEqual(['PUT gemini {"key":"my-key"}', 'PUT groq {"key":"other"}'])
})

test('does not use an older Groq key until the user says so', async () => {
  saved.groq = true
  render(<SettingsPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Use it' }))

  await vi.waitFor(() => expect(screen.queryByText(/does not use this key yet/)).toBeNull())
  expect(isGroqOn).toBe(true)
})
