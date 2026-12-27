import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { App } from './App.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.location.hash = ''
})

test('goes to the new page and names the tab, then returns to where the user was', async () => {
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json([])))
  render(<App />)
  expect(document.title).toBe('Find papers · Episteme')
  const box = screen.getByRole('searchbox')
  box.focus()

  window.location.hash = '#my-papers'

  await waitFor(() => expect(document.title).toBe('My papers · Episteme'))
  expect(document.activeElement).toBe(screen.getByRole('main', { name: 'My papers' }))

  window.location.hash = ''

  await waitFor(() => expect(document.activeElement).toBe(box))
})

test('opens a paper on top of the page, and closes it again', async () => {
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', (address: string) =>
    Promise.resolve(
      address.endsWith('/profile')
        ? Response.json({ detail: { code: 'not_found', message: 'No such paper.' } }, { status: 404 })
        : Response.json([]),
    ),
  )
  window.location.hash = '#my-papers'
  render(<App />)
  const page = screen.getByRole('main', { name: 'My papers' })

  window.location.hash = '#paper/3'

  const panel = await screen.findByRole('dialog', { name: 'One paper' })
  expect(await screen.findByText('No such paper.')).toBeTruthy()
  expect(document.activeElement).toBe(panel)
  expect(page.isConnected).toBe(true)
  expect(page.closest('[inert]')).toBeTruthy()

  fireEvent.keyDown(panel, { key: 'Escape' })

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(window.location.hash).toBe('#my-papers')
  expect(page.closest('[inert]')).toBeNull()
})
