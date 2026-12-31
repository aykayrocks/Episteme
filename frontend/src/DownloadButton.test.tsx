import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Problem } from './api.ts'
import { DownloadButton } from './DownloadButton.tsx'
import type { FileContent } from './download/content.ts'

const content: FileContent = {
  title: 'Sleep',
  parts: [{ isWide: false, blocks: [{ kind: 'title', text: 'Sleep' }] }],
}
let saved: string[]

beforeEach(() => {
  saved = []
  // jsdom has no downloads.
  URL.createObjectURL = () => 'blob:sleep'
  URL.revokeObjectURL = () => undefined
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download)
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test('downloads the chosen type under a clear name', async () => {
  render(
    <DownloadButton
      title="Sleep: a study?"
      describe={() => Promise.resolve(content)}
      writeExcel={() => Promise.resolve(new Blob())}
    />,
  )
  expect(screen.queryByRole('button', { name: 'Word' })).toBeNull()
  press('Download')
  press('Word')
  await screen.findByText(/Your Word file is ready/)
  press('Excel')
  await screen.findByText(/Your Excel file is ready/)
  expect(saved).toEqual(['Episteme - Sleep a study.docx', 'Episteme - Sleep a study.xlsx'])
})

test('offers Excel only for a table', () => {
  render(<DownloadButton title="Sleep" describe={() => Promise.resolve(content)} />)
  press('Download')
  expect(screen.getByRole('button', { name: 'PDF' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Excel' })).toBeNull()
})

test('says what went wrong, and lets the user try again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const describe = vi
    .fn<() => Promise<FileContent>>()
    .mockRejectedValueOnce(new Problem('letters', 'Download it for Word instead.'))
    .mockRejectedValueOnce(new Error('secret detail'))
    .mockResolvedValue(content)
  render(<DownloadButton title="Sleep" describe={describe} />)
  press('Download')
  press('Word')
  expect((await screen.findByRole('alert')).textContent).toBe('Download it for Word instead.')
  press('Word')
  await screen.findByText(/could not make this file/)
  expect(saved).toEqual([])
  press('Word')
  await screen.findByText(/Your Word file is ready/)
  expect(screen.queryByRole('alert')).toBeNull()
})
