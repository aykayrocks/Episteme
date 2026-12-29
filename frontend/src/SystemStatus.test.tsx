import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { SystemStatus } from './SystemStatus.tsx'

// These tests replace fetch with a stand-in, so they check the page without a backend.
function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status })
}

const healthy = { status: 'healthy', database: 'connected', schema_version: '0003' }
const unhealthy = { status: 'unhealthy', database: 'unavailable', schema_version: null }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('says nothing when everything works', async () => {
  const fetchStub = vi.fn().mockResolvedValue(reply(200, healthy))
  vi.stubGlobal('fetch', fetchStub)

  render(<SystemStatus />)

  expect(screen.getByRole('status').textContent).toBe('')
  await act(() => Promise.resolve())
  expect(fetchStub).toHaveBeenCalledOnce()
  expect(screen.getByRole('status').textContent).toBe('')
  expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Open-source licences' })).toBeTruthy()
})

test('explains a database problem', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(503, unhealthy)))

  render(<SystemStatus />)

  expect(await screen.findByText(/cannot open its database/)).toBeTruthy()
})

test.each([
  ['the connection fails', vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))],
  ['Vite cannot reach the backend', vi.fn().mockResolvedValue(new Response('', { status: 502 }))],
])('explains a stopped backend when %s', async (_reason, fetchStub) => {
  vi.stubGlobal('fetch', fetchStub)

  render(<SystemStatus />)

  expect(await screen.findByText(/Episteme has stopped/)).toBeTruthy()
})

test('recovers when the user checks again', async () => {
  const fetchStub = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(reply(200, healthy))
  vi.stubGlobal('fetch', fetchStub)
  render(<SystemStatus />)
  await screen.findByText(/Episteme has stopped/)

  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))

  expect(screen.getByText('Checking…')).toBeTruthy()
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe(''))
  expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
})
