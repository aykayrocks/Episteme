import { cleanup, render, screen, waitFor } from '@testing-library/react'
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
