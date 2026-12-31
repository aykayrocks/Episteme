import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { readLicences } from '../licences.ts'
import { LicencesPage } from './LicencesPage.tsx'

afterEach(cleanup)

test('shows our own licence, and those of the fonts and the code', async () => {
  render(<LicencesPage />)

  expect(await screen.findByText(/Copyright \(c\) 2026 Kumari Akshara/)).toBeTruthy()
  expect(screen.getByText('Roboto')).toBeTruthy()
  expect(screen.getByText(/The Caveat Project Authors/)).toBeTruthy()
  expect(screen.getByText(/react-dom/)).toBeTruthy()
})

test('has a full text for everything', () => {
  const { fonts, code } = readLicences()

  for (const { names, text } of [...fonts, ...code]) {
    expect(text.length, names.join()).toBeGreaterThan(400)
    expect(text, names.join()).toMatch(/copyright/i)
  }
  // Tools that only developers use do not reach a visitor.
  expect(code.flatMap(({ names }) => names)).not.toContain('vitest')
})
