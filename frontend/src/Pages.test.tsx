import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  expect(document.title).toBe('Home · Episteme')
  const box = screen.getByRole('searchbox')
  box.focus()

  window.location.hash = '#my-papers'

  await waitFor(() => expect(document.title).toBe('My papers · Episteme'))
  expect(document.activeElement).toBe(screen.getByRole('main', { name: 'My papers' }))

  window.location.hash = ''

  await waitFor(() => expect(document.activeElement).toBe(box))
})

test('a search on the first page leads to the page with the papers', async () => {
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', (address: string) =>
    Promise.resolve(
      address.startsWith('/api/search')
        ? Response.json({ found_by: 'words', total: 0, has_more: false, papers: [] })
        : Response.json([]),
    ),
  )
  render(<App />)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tea' } })
  fireEvent.click(screen.getByRole('button', { name: 'Find papers' }))

  await waitFor(() => expect(document.title).toBe('Question · Episteme'))
  expect(window.location.hash).toBe('#question')
  expect(await screen.findByText(/No papers found/)).toBeTruthy()
  expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('tea')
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

test('has the same four pages at the top and in the sidebar', () => {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json([])))
  window.location.hash = '#gaps'
  render(<App />)

  for (const name of ['Steps', 'Main']) {
    const menu = within(screen.getByRole('navigation', { name }))
    for (const page of ['Question', 'Compare', 'Gaps', 'My papers']) {
      expect(menu.getByRole('link', { name: page })).toBeTruthy()
    }
    expect(menu.getByRole('link', { current: 'page' }).textContent).toBe('Gaps')
  }
})

test('keeps the sidebar closed until the user opens it, then keeps it open on the next page', async () => {
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json([])))
  render(<App />)
  const menu = screen.getByRole('button', { name: 'Menu' })
  expect(menu.getAttribute('aria-expanded')).toBe('false')

  fireEvent.click(menu)
  expect(menu.getAttribute('aria-expanded')).toBe('true')

  window.location.hash = '#compare'
  await waitFor(() => expect(document.title).toBe('Compare papers · Episteme'))
  expect(menu.getAttribute('aria-expanded')).toBe('true')

  fireEvent.click(screen.getByRole('button', { name: 'Close the sidebar' }))
  expect(menu.getAttribute('aria-expanded')).toBe('false')
})
