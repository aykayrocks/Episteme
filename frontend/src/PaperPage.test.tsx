import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Answer, Paper, Profile, ProfileReply } from './api.ts'
import { LibraryProvider } from './LibraryProvider.tsx'
import { PaperPage } from './PaperPage.tsx'

const paper: Paper = {
  id: 7,
  doi: null,
  title: 'Sleep and memory',
  authors: [],
  year: 2020,
  venue: null,
  abstract: 'We asked students.',
  url: null,
  pdf_url: null,
  free_url: null,
  cited_by_count: null,
  is_retracted: false,
  file_name: 'sleep.pdf',
  full_text: 'yours',
  is_saved: true,
  is_listed: false,
  collection_ids: [],
  has_profile: false,
  notes: [],
  saved_method: null,
  tags: [],
  reading_status: null,
  reading_since: null,
  field_ids: [17],
  indexed_in: null,
  abstract_from: null,
}
const nothing: Answer = { state: 'not_stated', text: '', quotes: [] }
const method: Answer = {
  state: 'found',
  text: 'Students kept a diary.',
  quotes: [{ text: 'We asked forty students to write a diary.', page: 3, section: 'methods' }],
}
const parts =
  'research_question objective methodology dataset techniques evaluation findings limitations ' +
  'future_work region assumptions'
const profile: Profile = {
  answers: {
    ...Object.fromEntries(parts.split(' ').map((name) => [name, nothing])),
    methodology: method,
    limitations: { state: 'unconfirmed', text: '', quotes: [] },
  },
  words: [{ word: 'cohort', meaning: 'A group that is followed over time.' }],
  suggestions: ['Why forty students?'],
  source: { kind: 'pdf', is_partial: false },
  model: 'gemini',
}

// A tiny backend. It remembers changes, so the tests see what the user would see.
let current: ProfileReply
let hasKey: boolean
let sent: string[]
// Whether the backend finds the title of the paper in a PDF.
let isRightPdf: boolean

beforeEach(() => {
  current = { paper, profile: null, questions: [], is_outdated: false }
  hasKey = true
  sent = []
  isRightPdf = true
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const method_ = options?.method ?? 'GET'
    if (method_ !== 'GET') sent.push(`${method_} ${address}`)
    if (address === '/api/comparison-list') return Promise.resolve(Response.json([]))
    if (address === '/api/papers') return Promise.resolve(Response.json([current.paper]))
    if (address === '/api/collections') return Promise.resolve(Response.json([]))
    if (address === '/api/comparisons/saved') return Promise.resolve(Response.json([]))
    if (address === '/api/keys/groq') return Promise.resolve(Response.json({ saved: false }))
    if (address === '/api/keys/gemini') {
      hasKey = true
      return Promise.resolve(Response.json({ saved: true }))
    }
    if (method_ === 'POST' && !hasKey) {
      const detail = { code: 'key_missing', message: 'Add your free Gemini key first.' }
      return Promise.resolve(Response.json({ detail }, { status: 400 }))
    }
    if (method_ === 'POST' && address.endsWith('/profile')) current = { ...current, profile }
    if (method_ === 'POST' && address.endsWith('/questions')) {
      const { text } = JSON.parse(String(options?.body)) as { text: string }
      const question = { text, answer: nothing, source: profile.source }
      current = { ...current, questions: [question] }
    }
    if (address.startsWith('/api/papers/7/pdf')) {
      if (!isRightPdf && !address.endsWith('is_sure=true')) {
        const detail = { code: 'unsure', message: 'This PDF may be another paper.' }
        return Promise.resolve(Response.json({ detail }, { status: 409 }))
      }
      current = { ...current, paper, is_outdated: current.profile !== null }
      return Promise.resolve(Response.json(paper))
    }
    if (address.endsWith('/saved-method')) {
      current = { ...current, paper: { ...paper, saved_method: method } }
      return Promise.resolve(Response.json(current.paper))
    }
    if (address.endsWith('/saved')) {
      current = {
        paper: { ...paper, is_saved: false },
        profile: null,
        questions: [],
        is_outdated: false,
      }
      return Promise.resolve(Response.json(current.paper))
    }
    if (address.includes('/notes')) {
      const { text } = JSON.parse(String(options?.body ?? '{}')) as { text?: string }
      const id = Number(address.split('/notes/')[1]) || current.paper.notes.length + 1
      const others = current.paper.notes.filter((note) => note.id !== id)
      const notes = text ? [{ id, text, written_at: '2026-12-28T10:00:00Z' }, ...others] : others
      current = { ...current, paper: { ...current.paper, notes } }
      return Promise.resolve(Response.json(current.paper))
    }
    return Promise.resolve(Response.json(current))
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show() {
  render(
    <LibraryProvider>
      <PaperPage paperId={7} />
    </LibraryProvider>,
  )
}

const part = (title: string) =>
  within(screen.getByRole('heading', { name: title }).closest('article')!)

test('warns before the PDF goes to Google, and sends nothing by itself', async () => {
  show()

  expect(await screen.findByText('The text of your PDF goes to Google.')).toBeTruthy()
  expect(sent).toEqual([])
})

test('asks for the key at the first profile, then goes on by itself', async () => {
  hasKey = false
  show()
  expect(await screen.findByRole('button', { name: /make the profile/ })).toBeTruthy()
  expect(screen.queryByLabelText('Gemini key')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: /make the profile/ }))
  const keyBox = await screen.findByLabelText('Gemini key')
  expect(screen.getByText('You must be 18 or older.')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Google’s terms' }).getAttribute('href')).toBe(
    'https://ai.google.dev/gemini-api/terms',
  )
  fireEvent.change(keyBox, { target: { value: 'abc' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  // Episteme asks once about a Groq key too, before it goes on.
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))

  expect(await screen.findByText('Students kept a diary.')).toBeTruthy()
  expect(screen.queryByLabelText('Gemini key')).toBeNull()
})

test('shows answers with quotes, and says when something is missing', async () => {
  current = { ...current, profile }
  show()

  expect(await screen.findByText('Students kept a diary.')).toBeTruthy()
  const link = part('Methodology').getByRole('link', { name: 'Page 3 of the PDF' })
  expect(link.getAttribute('href')).toBe('/api/uploads/7/pdf#page=3')
  expect(part('Dataset').getByText('Not stated.')).toBeTruthy()
  expect(part('Limitations').getByText(/^Not confirmed/)).toBeTruthy()
})

test('explains a difficult word where it stands, and lists the others', async () => {
  const words = [...profile.words, { word: 'Diary', meaning: 'A book to write in every day.' }]
  current = { ...current, profile: { ...profile, words } }
  show()

  fireEvent.click(await screen.findByRole('button', { name: 'diary' }))
  expect(screen.getByText(/A book to write in every day/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'diary' }))
  expect(screen.queryByText(/A book to write in every day/)).toBeNull()

  const others = part('Other difficult words')
  expect(others.getByText('cohort')).toBeTruthy()
  expect(others.queryByText('Diary')).toBeNull()
})

test('asks a suggested question once', async () => {
  current = { ...current, profile }
  show()

  fireEvent.click(await screen.findByRole('button', { name: 'Why forty students?' }))

  expect(await screen.findByRole('heading', { name: 'Why forty students?' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Why forty students?' })).toBeNull()
})

test('saves the methodology', async () => {
  current = { ...current, profile }
  show()

  fireEvent.click(await screen.findByRole('button', { name: 'Save this methodology' }))
  expect(
    await screen.findByRole('button', { name: 'Remove from saved methodologies' }),
  ).toBeTruthy()

  expect(sent).toEqual(['PUT /api/papers/7/saved-method'])
})

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test('adds several notes, changes one and asks before deleting one', async () => {
  show()
  for (const text of ['Read again.', 'Few students.']) {
    fireEvent.change(await screen.findByLabelText('A new note'), { target: { value: text } })
    press('Add note')
    await screen.findByText(text, { selector: '.note' })
  }
  const shown = () => [...document.querySelectorAll('.notes .note')].map((one) => one.textContent)
  expect(shown()).toEqual(['Few students.', 'Read again.'])
  expect(screen.getAllByText('Dec 28, 2026')).toHaveLength(2)
  expect(screen.getByLabelText<HTMLTextAreaElement>('A new note').value).toBe('')

  fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0])
  fireEvent.change(screen.getByLabelText('Change this note'), { target: { value: 'Only 40.' } })
  press('Save note')
  await screen.findByText('Only 40.', { selector: '.note' })

  fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[1])
  expect(screen.getByText('Delete this note?')).toBeTruthy()
  press('Delete it')
  await waitFor(() => expect(shown()).toEqual(['Only 40.']))
  const at = '/api/papers/7/notes'
  expect(sent).toEqual([`POST ${at}`, `POST ${at}`, `PUT ${at}/2`, `DELETE ${at}/1`])
})

const good = { id: 1, text: 'Good.', written_at: null }

test('Escape answers the question about removing, and does not close the window', async () => {
  current = { ...current, paper: { ...paper, notes: [good] }, profile }
  const close = vi.fn()
  render(
    <LibraryProvider>
      <div onKeyDown={close}>
        <PaperPage paperId={7} />
      </div>
    </LibraryProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Saved' }))
  press('Remove from My papers')
  fireEvent.keyDown(screen.getByRole('button', { name: 'Keep it' }), { key: 'Escape' })
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(close).not.toHaveBeenCalled()
  expect(sent).toEqual([])
})

test('empties the page when the user removes the paper', async () => {
  current = { ...current, paper: { ...paper, notes: [good] }, profile }
  show()
  await screen.findByText('Students kept a diary.')

  press('Saved')
  press('Remove from My papers')
  expect(screen.getByText(/^This also deletes your note and Episteme’s copy of your PDF/)).toBeTruthy()
  press('Keep it')
  expect(sent).toEqual([])

  press('Remove from My papers')
  press('Remove it')

  await waitFor(() => expect(screen.queryByText('Students kept a diary.')).toBeNull())
  // A note is only for a saved paper.
  expect(await screen.findByText('Save this paper to add notes')).toBeTruthy()
  expect(screen.queryByRole('textbox', { name: 'A new note' })).toBeNull()
})

test('keeps a note that is not saved yet when the user visits another page', async () => {
  show()
  fireEvent.change(await screen.findByLabelText('A new note'), { target: { value: 'Half a tho' } })
  cleanup()

  show()

  const note = await screen.findByLabelText<HTMLTextAreaElement>('A new note')
  expect(note.value).toBe('Half a tho')
  expect(screen.getByText('Not saved yet')).toBeTruthy()
})

test('empties the question box after an answer', async () => {
  current = { ...current, profile }
  show()
  const box = await screen.findByLabelText<HTMLInputElement>('Your own question')
  fireEvent.change(box, { target: { value: 'Who paid?' } })

  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))

  await screen.findByRole('heading', { name: 'Who paid?' })
  await waitFor(() => expect(box.value).toBe(''))
})

test('does not say that a paper leaves something out when it read only the abstract', async () => {
  const source = { kind: 'abstract' as const, is_partial: false }
  current = { ...current, profile: { ...profile, source } }
  show()

  expect(await screen.findByText('Students kept a diary.')).toBeTruthy()
  expect(part('Dataset').getByText('Not stated in the abstract.')).toBeTruthy()
})

const withoutPdf: Paper = { ...paper, file_name: null, full_text: 'none' }

function choosePdf() {
  const file = new File(['%PDF-'], 'my sleep.pdf', { type: 'application/pdf' })
  fireEvent.change(screen.getByLabelText('PDF of this paper'), { target: { files: [file] } })
}

test('adds a PDF on the page of the paper itself', async () => {
  const source = { kind: 'abstract' as const, is_partial: false }
  current = { ...current, paper: withoutPdf, profile: { ...profile, source } }
  show()
  await screen.findByText('Why only the abstract, and how to get a fuller profile')

  choosePdf()

  expect(await screen.findByText(/^Your PDF is added/)).toBeTruthy()
  expect(screen.getByRole('heading', { name: /There is more to read now/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Replace your PDF' })).toBeTruthy()
  // Nothing goes to Google by itself.
  expect(sent).toEqual(['PUT /api/papers/7/pdf?name=my+sleep.pdf&is_sure=false'])
})

test('asks before it adds a PDF that looks like another paper', async () => {
  isRightPdf = false
  current = { ...current, paper: withoutPdf }
  show()
  await screen.findByRole('button', { name: 'Add the PDF' })

  choosePdf()
  fireEvent.click(await screen.findByRole('button', { name: 'Don’t add it' }))
  expect(screen.queryByText('This PDF may be another paper.')).toBeNull()

  choosePdf()
  fireEvent.click(await screen.findByRole('button', { name: 'Add “my sleep.pdf” anyway' }))

  expect(await screen.findByText(/^Your PDF is added/)).toBeTruthy()
  expect(screen.queryByText('This PDF may be another paper.')).toBeNull()
})

test('shows the abstract, and says so when there is none', async () => {
  current = { ...current, paper: { ...paper, abstract: 'We asked forty students.' } }
  show()
  expect((await screen.findByText('We asked forty students.')).closest('details')).toBeNull()
  cleanup()

  current = { ...current, paper: { ...paper, abstract: null } }
  show()
  expect(await screen.findByText('(No abstract provided in the study)')).toBeTruthy()
})

test.each([
  ['the full paper', { kind: 'pdf' as const, is_partial: false }],
  ['part of the paper', { kind: 'text' as const, is_partial: true }],
  ['the abstract only', { kind: 'abstract' as const, is_partial: false }],
])('says that an AI wrote the answers from %s', async (read, source) => {
  current = { ...current, profile: { ...profile, source } }
  show()

  expect(await screen.findByText(new RegExp(`An AI wrote these answers from ${read}`))).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Make it again' }))
  expect(screen.getByRole('button', { name: /ake the profile/ })).toBeTruthy()
})
