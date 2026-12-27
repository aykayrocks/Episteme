import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Answer, Paper, Profile, ProfileReply, QuickLookReply } from './api.ts'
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
  cited_by_count: null,
  is_retracted: false,
  file_name: 'sleep.pdf',
  full_text: 'yours',
  is_saved: true,
  is_listed: false,
  collection_ids: [],
  has_profile: false,
  note: null,
  saved_method: null,
  tags: [],
  reading_status: null,
  reading_page: null,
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
let hasGroqKey: boolean
// Whether the backend finds the title of the paper in a PDF.
let isRightPdf: boolean
let quickLook: QuickLookReply

beforeEach(() => {
  current = { paper, profile: null, questions: [], is_outdated: false }
  hasKey = true
  sent = []
  hasGroqKey = false
  isRightPdf = true
  quickLook = { aim: [], future_work: [], source: profile.source }
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const method_ = options?.method ?? 'GET'
    if (method_ !== 'GET') sent.push(`${method_} ${address}`)
    if (address === '/api/comparison-list') return Promise.resolve(Response.json([]))
    if (address === '/api/papers') return Promise.resolve(Response.json([current.paper]))
    if (address === '/api/collections') return Promise.resolve(Response.json([]))
    if (address === '/api/keys/groq') {
      if (method_ !== 'GET') hasGroqKey = method_ === 'PUT'
      return Promise.resolve(Response.json({ saved: hasGroqKey }))
    }
    if (address === '/api/keys/gemini') {
      hasKey = true
      return Promise.resolve(Response.json({ saved: true }))
    }
    if (address.endsWith('/quick-look')) return Promise.resolve(Response.json(quickLook))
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
    if (address.endsWith('/note')) return Promise.resolve(Response.json(current.paper))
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

test('saves the methodology and a note', async () => {
  current = { ...current, profile }
  show()

  fireEvent.click(await screen.findByRole('button', { name: 'Save this methodology' }))
  expect(
    await screen.findByRole('button', { name: 'Remove from saved methodologies' }),
  ).toBeTruthy()

  fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'Read again.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
  expect(await screen.findByText('Saved', { selector: '.facts' })).toBeTruthy()
  await waitFor(() =>
    expect(sent).toEqual(['PUT /api/papers/7/saved-method', 'PUT /api/papers/7/note']),
  )
})

test('empties the page when the user removes the paper', async () => {
  vi.stubGlobal('confirm', () => true)
  current = { ...current, paper: { ...paper, note: 'Good.' }, profile }
  show()
  await screen.findByText('Students kept a diary.')

  fireEvent.click(screen.getByRole('button', { name: 'Remove' }))

  await waitFor(() => expect(screen.queryByText('Students kept a diary.')).toBeNull())
  const note = await screen.findByLabelText<HTMLTextAreaElement>('Your note')
  expect(note.value).toBe('')
})

test('keeps a note that is not saved yet when the user visits another page', async () => {
  show()
  fireEvent.change(await screen.findByLabelText('Your note'), { target: { value: 'Half a tho' } })
  cleanup()

  show()

  const note = await screen.findByLabelText<HTMLTextAreaElement>('Your note')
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

test('lets the user add Groq as a helper, and remove it again', async () => {
  show()

  fireEvent.click(await screen.findByText('Optional: let Groq help when Gemini is slow'))
  fireEvent.change(screen.getByLabelText('Groq key'), { target: { value: 'gsk_1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText(/Short texts, such as an abstract, then go to Groq/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Remove the Groq key' }))

  expect(await screen.findByText('Optional: let Groq help when Gemini is slow')).toBeTruthy()
  expect(sent).toEqual(['PUT /api/keys/groq', 'DELETE /api/keys/groq'])
})

test('shows a quick look without a key, marked as a guess', async () => {
  hasKey = false
  quickLook.aim = [{ text: 'This study aimed to test sleep.', page: 2, section: 'introduction' }]
  show()

  fireEvent.click(await screen.findByRole('button', { name: 'Take a quick look' }))

  expect(await screen.findByText('This study aimed to test sleep.')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Page 2 of the PDF' })).toBeTruthy()
  expect(screen.getByText('This is a guess.')).toBeTruthy()
  // Nothing was found about future work.
  expect(screen.getAllByText(/^Nothing found/)).toHaveLength(1)
  expect(sent).toEqual(['POST /api/papers/7/quick-look'])
  // The profile is still there to make.
  expect(screen.getByRole('button', { name: 'Send it and make the profile' })).toBeTruthy()
})

test('forgets the quick look when the user adds another PDF', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Take a quick look' }))
  await screen.findByText('This is a guess.')

  const file = new File(['%PDF-'], 'other.pdf')
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } })

  expect(await screen.findByRole('button', { name: 'Take a quick look' })).toBeTruthy()
})

test('leaves the quick look out when there is a profile', async () => {
  current = { ...current, profile }
  show()

  await screen.findByRole('heading', { name: 'Profile' })
  expect(screen.queryByText('Quick look, without a key')).toBeNull()
})
