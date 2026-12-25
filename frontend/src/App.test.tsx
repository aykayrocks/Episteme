import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'

// The search and the library have their own tests.
vi.mock('./SearchPage.tsx', () => ({ SearchPage: () => null }))
vi.mock('./LibraryProvider.tsx', () => ({ LibraryProvider: () => null }))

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

test('says it is checking, then shows that everything works', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, healthy)))

  render(<App />)

  expect(screen.getByText('Checking…')).toBeTruthy()
  expect(await screen.findByText(/Database healthy \(structure version 0003\)/)).toBeTruthy()
})

test('explains a database problem', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(503, unhealthy)))

  render(<App />)

  expect(await screen.findByText(/cannot read the database/)).toBeTruthy()
})

test.each([
  ['the connection fails', vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))],
  ['Vite cannot reach the backend', vi.fn().mockResolvedValue(new Response('', { status: 502 }))],
])('explains a stopped backend when %s', async (_reason, fetchStub) => {
  vi.stubGlobal('fetch', fetchStub)

  render(<App />)

  expect(await screen.findByText(/Cannot reach the backend/)).toBeTruthy()
})

test('recovers when the user checks again', async () => {
  const fetchStub = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(reply(200, healthy))
  vi.stubGlobal('fetch', fetchStub)
  render(<App />)
  await screen.findByText(/Cannot reach the backend/)

  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))

  expect(await screen.findByText(/Database healthy/)).toBeTruthy()
})
