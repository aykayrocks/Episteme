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
      if (method === 'PUT') isGroqOn = (JSON.parse(String(options?.body)) as { on: boolean }).on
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

test('sends nothing to Groq until the user ticks the box', async () => {
  render(<SettingsPage />)
  const box = screen.getByRole<HTMLInputElement>('checkbox', { name: /Send short texts to Groq/ })
  await vi.waitFor(() => expect(box.disabled).toBe(false))
  expect(box.checked).toBe(false)

  fireEvent.click(box)

  await vi.waitFor(() => expect(box.checked).toBe(true))
  expect(isGroqOn).toBe(true)
})
