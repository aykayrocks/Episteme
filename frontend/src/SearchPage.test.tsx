import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Paper } from './api.ts'
import { LibraryProvider } from './LibraryProvider.tsx'
import { Questions } from './Questions.tsx'
import { SearchPage } from './SearchPage.tsx'

const paper: Paper = {
  id: 1,
  doi: '10.1/abc',
  title: 'Clean air',
  authors: ['A. One', 'B. Two', 'C. Three', 'D. Four'],
  year: 2020,
  venue: 'Air Journal',
  abstract: 'We measured air.',
  url: 'https://doi.org/10.1/abc',
  pdf_url: null,
  free_url: null,
  cited_by_count: 1200,
  is_retracted: true,
  file_name: null,
  full_text: 'none',
  is_saved: false,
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

// Each test decides how the backend answers a search and whether a key is saved.
let hasKey: boolean
let answers: Response[]
let searches: string[]
let listed: Paper[]

beforeEach(() => {
  hasKey = true
  answers = []
  searches = []
  listed = []
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    if (address === '/api/keys/openalex') {
      if (options?.method === 'PUT') hasKey = true
      return Promise.resolve(Response.json({ saved: hasKey }))
    }
    // Nothing is saved in these tests.
    if (['/api/papers', '/api/collections', '/api/comparisons/saved'].includes(address)) {
      return Promise.resolve(Response.json([]))
    }
    if (address === '/api/comparison-list') return Promise.resolve(Response.json(listed))
    if (address.startsWith('/api/comparison-list/')) {
      listed = options?.method === 'PUT' ? [{ ...paper, is_listed: true }] : []
      return Promise.resolve(Response.json(listed[0] ?? null))
    }
    searches.push(address)
    return Promise.resolve(answers.shift())
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show() {
  render(
    <LibraryProvider>
      <SearchPage />
    </LibraryProvider>,
  )
}

function search(words: string) {
  fireEvent.change(screen.getByLabelText('What do you want to find out?'), {
    target: { value: words },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

test('shows the papers it finds, with a warning on a withdrawn one', async () => {
  answers = [Response.json({ found_by: 'words', total: 1, has_more: false, papers: [paper] })]
  show()

  search('air & noise')

  const title = await screen.findByRole('link', { name: 'Clean air' })
  expect(title.getAttribute('href')).toBe('#paper/1')
  expect(screen.getByText('Link to the paper').getAttribute('href')).toBe(paper.url)
  expect(screen.getByText('A. One, B. Two, C. Three and 1 more · 2020 · Air Journal')).toBeTruthy()
  expect(screen.getByText(/Retracted/)).toBeTruthy()
  expect(searches).toEqual(['/api/search?q=air+%26+noise&page=1'])
})

test('compares a paper without saving it', async () => {
  answers = [Response.json({ found_by: 'words', total: 1, has_more: false, papers: [paper] })]
  show()
  search('air')
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Compare' }))

  const compare = await screen.findByRole('checkbox', { name: 'Compare', checked: true })
  expect(screen.getByText('Cite and more')).toBeTruthy()
  fireEvent.click(compare)

  expect(await screen.findByRole('checkbox', { name: 'Compare', checked: false })).toBeTruthy()
})

test('searches again when the user picks an order or a filter', async () => {
  const reply = { found_by: 'words', total: 1, has_more: false, papers: [paper] }
  answers = [Response.json(reply), Response.json(reply), Response.json(reply)]
  show()
  search('air')
  await screen.findByText('Clean air')
  fireEvent.click(screen.getByLabelText('Only full free PDFs'))
  await screen.findByText('Clean air')

  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'cited' } })

  expect(await screen.findByText(/must be in the title/)).toBeTruthy()
  expect(searches).toEqual([
    '/api/search?q=air&page=1',
    '/api/search?q=air&page=1&has_pdf=true',
    '/api/search?q=air&page=1&sort=cited&has_pdf=true',
  ])
})

test('shows the sort bar only when there is something to sort', async () => {
  answers = [Response.json({ found_by: 'link', total: 1, has_more: false, papers: [paper] })]
  show()
  expect(screen.queryByLabelText('Sort by')).toBeNull()
  search('https://doi.org/10.1/abc')
  await screen.findByText('Clean air')
  expect(screen.queryByLabelText('Sort by')).toBeNull()
})

test('folds the filters behind a button that says how many are in use', () => {
  show()
  const button = screen.getByRole('button', { name: 'Filters' })
  expect(button.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(button)
  fireEvent.change(screen.getByLabelText('Author'), { target: { value: 'Lee' } })
  fireEvent.click(box('OpenAlex'))

  const open = screen.getByRole('button', { name: 'Filters (2 in use)' })
  expect(open.getAttribute('aria-expanded')).toBe('true')
})

test('narrows the papers to the last years, and back to any year', async () => {
  const reply = { found_by: 'words', total: 1, has_more: false, papers: [paper] }
  answers = [1, 2, 3].map(() => Response.json(reply))
  show()
  const period = (name: string) => screen.getByRole('button', { name })
  fireEvent.change(screen.getByLabelText('To year'), { target: { value: '2015' } })
  search('air')
  await screen.findByText('Clean air')
  expect(period('Any year').getAttribute('aria-pressed')).toBe('false')

  fireEvent.click(period('Last 3 years'))
  await screen.findByText('Clean air')
  expect(period('Last 3 years').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(period('Any year'))
  await screen.findByText('Clean air')

  // The year that the user typed before would leave nothing over.
  expect(searches).toEqual([
    '/api/search?q=air&page=1&year_to=2015',
    `/api/search?q=air&page=1&year_from=${new Date().getFullYear() - 2}`,
    '/api/search?q=air&page=1',
  ])
})

test('keeps the choices in reach when nothing was found', async () => {
  const reply = { found_by: 'words', total: 1, has_more: false, papers: [paper] }
  answers = [Response.json(reply), Response.json({ ...reply, total: 0, papers: [] })]
  show()
  search('air')
  await screen.findByText('Clean air')
  fireEvent.click(screen.getByLabelText('Only full free PDFs'))

  await screen.findByText(/No papers found/)
  expect(screen.getByLabelText<HTMLInputElement>('Only full free PDFs').checked).toBe(true)
})

test('says how much of each paper there is to read', async () => {
  const papers: Paper[] = [
    { ...paper, id: 1, full_text: 'online', pdf_url: 'https://a.org/1.pdf' },
    { ...paper, id: 2, full_text: 'none', free_url: 'https://library.edu/2' },
    { ...paper, id: 3, full_text: 'refused', pdf_url: 'https://a.org/3.pdf' },
    { ...paper, id: 4 },
    { ...paper, id: 5, abstract: null },
  ]
  answers = [Response.json({ found_by: 'words', total: 5, has_more: false, papers })]
  const { container } = render(
    <LibraryProvider>
      <SearchPage />
    </LibraryProvider>,
  )
  search('air')
  await screen.findAllByText('Clean air')

  expect([...container.querySelectorAll('.read-label')].map((one) => one.textContent)).toEqual([
    'Full paper, free',
    'Free on another website',
    'Free on another website',
    'Abstract only',
    'Title only, no abstract',
  ])
  const link = screen.getByRole('link', { name: 'Free copy on another website', hidden: true })
  expect(link.getAttribute('href')).toBe('https://library.edu/2')
})

const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })
const ticked = () =>
  ['All sources', 'OpenAlex', 'arXiv', 'PubMed', 'Crossref'].filter((name) => box(name).checked)

test('shows papers from the ticked sources', async () => {
  const found = { ...paper, indexed_in: ['crossref', 'doaj', 'arxiv'], abstract_from: 'Europe PMC' }
  const reply = { found_by: 'words', total: 1, has_more: false, papers: [found] }
  answers = [1, 2, 3].map(() => Response.json(reply))
  show()
  expect(ticked()).toEqual(['All sources', 'OpenAlex', 'arXiv', 'PubMed', 'Crossref'])
  search('air')
  expect(await screen.findByText('Listed in arXiv · Crossref')).toBeTruthy()
  expect(screen.getByText('Abstract, from Europe PMC')).toBeTruthy()

  // OpenAlex has the papers of PubMed too, so this finds the same papers and asks nobody.
  fireEvent.click(box('PubMed'))
  expect(ticked()).toEqual(['OpenAlex', 'arXiv', 'Crossref'])
  expect(screen.getByText('Clean air')).toBeTruthy()
  // Two quick clicks: the second search counts, although the first one is still running.
  fireEvent.click(box('OpenAlex'))
  fireEvent.click(box('Crossref'))
  await screen.findByText('Clean air')

  expect(ticked()).toEqual(['arXiv'])
  expect(searches).toEqual([
    '/api/search?q=air&page=1',
    '/api/search?q=air&page=1&source=arxiv&source=crossref',
    '/api/search?q=air&page=1&source=arxiv',
  ])
})

test('"All sources" ticks and unticks every box', async () => {
  const reply = { found_by: 'words', total: 1, has_more: false, papers: [paper] }
  answers = [Response.json(reply), Response.json(reply)]
  show()
  search('air')
  await screen.findByText('Clean air')

  fireEvent.click(box('All sources'))
  expect(ticked()).toEqual([])
  expect(screen.getByText(/No source is ticked/)).toBeTruthy()
  expect(screen.queryByText('Clean air')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(searches).toHaveLength(1)

  // The same papers as before come back without a new search.
  fireEvent.click(box('All sources'))
  expect(ticked()).toHaveLength(5)
  expect(screen.getByText('Clean air')).toBeTruthy()
  expect(searches).toHaveLength(1)

  fireEvent.click(box('All sources'))
  fireEvent.click(box('PubMed'))
  await screen.findByText('Clean air')
  expect(ticked()).toEqual(['PubMed'])
  expect(searches[1]).toBe('/api/search?q=air&page=1&source=pubmed')
  for (const name of ['arXiv', 'Crossref', 'OpenAlex']) fireEvent.click(box(name))
  expect(box('All sources').checked).toBe(true)
})

test('explains the OpenAlex box', () => {
  show()
  const help = screen.getByRole('button', { name: 'What does OpenAlex mean?' })

  expect(screen.queryByRole('tooltip')).toBeNull()
  fireEvent.click(help)

  expect(screen.getByRole('tooltip').textContent).toContain('the other boxes change nothing')
})

test('says when it looked in abstracts too', async () => {
  const reply = { found_by: 'words', total: 1, has_more: false, papers: [paper] }
  answers = [Response.json(reply), Response.json({ ...reply, in_abstracts: true })]
  show()
  search('air')
  await screen.findByText('Clean air')

  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'cited' } })

  expect(await screen.findByText(/in the title or abstract/)).toBeTruthy()
  expect(screen.queryByText(/must be in the title/)).toBeNull()
})

test('switches to a search by meaning and back', async () => {
  const reply = { found_by: 'words', total: 1, has_more: false, papers: [paper] }
  answers = [Response.json(reply), Response.json(reply), Response.json(reply)]
  show()
  search('why is city air bad')

  fireEvent.click(await screen.findByRole('button', { name: /Search by meaning instead/ }))

  expect(await screen.findByText(/closest in meaning/)).toBeTruthy()
  expect(screen.getByRole('radio', { name: 'Meaning', checked: true })).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'Words' }))
  await screen.findByRole('button', { name: /Search by meaning instead/ })
  expect(searches).toEqual([
    '/api/search?q=why+is+city+air+bad&page=1',
    '/api/search?q=why+is+city+air+bad&page=1&by=meaning',
    '/api/search?q=why+is+city+air+bad&page=1',
  ])
})

test('explains each way to search to a mouse, a keyboard and a finger', () => {
  show()
  const about = () => screen.queryByRole('tooltip')?.textContent ?? ''
  const words = screen.getByRole('radio', { name: 'Words' })
  const meaning = screen.getByRole('radio', { name: 'Meaning' })
  expect(about()).toBe('')

  const mouse = { pointerType: 'mouse' }
  fireEvent.pointerEnter(meaning.closest('.explained')!, mouse)
  expect(about()).toMatch(/same idea, even if they use other words/)
  fireEvent.pointerLeave(meaning.closest('.explained')!, mouse)
  expect(about()).toBe('')

  fireEvent.focus(words)
  expect(about()).toMatch(/use the words you type/)
  fireEvent.keyDown(words, { key: 'Escape' })
  expect(about()).toBe('')

  const more = screen.getByRole('button', { name: 'What does Meaning mean?' })
  fireEvent.click(more)
  fireEvent.pointerLeave(more.parentElement!, { pointerType: 'touch' })
  expect(about()).toMatch(/same idea/)
  fireEvent.pointerDown(document.body)
  expect(about()).toBe('')
  // Reading about a choice does not choose it.
  expect((words as HTMLInputElement).checked).toBe(true)
})

test('offers a search by words when the search by meaning fails', async () => {
  const detail = { code: 'source_problem', message: 'OpenAlex has a problem right now.' }
  answers = [
    Response.json({ detail }, { status: 502 }),
    Response.json({ found_by: 'words', total: 1, has_more: false, papers: [paper] }),
  ]
  show()
  fireEvent.click(screen.getByRole('radio', { name: 'Meaning' }))
  search('air')

  fireEvent.click(await screen.findByRole('button', { name: 'Search by words instead' }))

  expect(await screen.findByText('Clean air')).toBeTruthy()
})

test('adds the next page below the first', async () => {
  answers = [
    Response.json({ found_by: 'words', total: 21, has_more: true, papers: [paper] }),
    Response.json({
      found_by: 'words',
      total: 21,
      has_more: false,
      papers: [paper, { ...paper, id: 2, title: 'Noise' }],
    }),
  ]
  show()
  search('air')

  fireEvent.click(await screen.findByRole('button', { name: 'Show more' }))

  expect(await screen.findByText('Noise')).toBeTruthy()
  expect(screen.getAllByRole('article')).toHaveLength(2)
})

test('says when nothing was found', async () => {
  answers = [Response.json({ found_by: 'words', total: 0, has_more: false, papers: [] })]
  show()

  search('qqqq')

  expect(await screen.findByText(/No papers found/)).toBeTruthy()
})

test('asks for a key when OpenAlex is too busy for people without one', async () => {
  hasKey = false
  const detail = { code: 'limit_reached', message: 'Add your free key to continue.' }
  answers = [Response.json({ detail }, { status: 429 })]
  show()
  search('air')
  await screen.findByText(detail.message)

  fireEvent.change(screen.getByLabelText('OpenAlex key'), { target: { value: 'my-key' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await vi.waitFor(() => expect(screen.queryByLabelText('OpenAlex key')).toBeNull())
})

test('asks for a key in a window when the free searches are used up, and then searches again', async () => {
  hasKey = false
  const detail = { code: 'searches_over', message: 'You have used today’s free searches.' }
  const over = () => Response.json({ detail }, { status: 429 })
  answers = [over(), over(), Response.json({ found_by: 'words', total: 1, has_more: false, papers: [paper] })]
  show()
  render(<Questions />)
  search('air')

  // Without a key, the page says why there are no papers.
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
  expect(await screen.findByText(detail.message)).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()

  search('air')
  fireEvent.change(await screen.findByLabelText('OpenAlex key'), { target: { value: 'my-key' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText(paper.title)).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('does not ask for a key that the user already has', async () => {
  const detail = { code: 'limit_reached', message: 'It starts again at midnight.' }
  answers = [Response.json({ detail }, { status: 429 })]
  show()

  search('air')

  expect(await screen.findByText(detail.message)).toBeTruthy()
  expect(screen.queryByLabelText('OpenAlex key')).toBeNull()
})

test('opens the paper behind a link', async () => {
  answers = [Response.json({ found_by: 'link', total: 1, has_more: false, papers: [paper] })]
  show()

  search('https://doi.org/10.1/abc')

  expect(await screen.findByText('This is the paper your link points to.')).toBeTruthy()
})

test('clears the filters, and keeps the words', async () => {
  const reply = { found_by: 'words', total: 1, has_more: false, papers: [paper] }
  answers = [1, 2, 3].map(() => Response.json(reply))
  show()
  fireEvent.click(box('arXiv'))
  fireEvent.click(box('OpenAlex'))
  fireEvent.change(screen.getByLabelText('Author'), { target: { value: 'Lee' } })
  search('air')
  await screen.findByText('Clean air')
  fireEvent.click(screen.getByLabelText('Only full free PDFs'))
  await screen.findByText('Clean air')

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))

  await screen.findByText('Clean air')
  expect(ticked()).toHaveLength(5)
  expect(screen.getByLabelText<HTMLInputElement>('Author').value).toBe('')
  expect(searches.at(-1)).toBe('/api/search?q=air&page=1')
})

function choosePdf(name: string) {
  const file = new File(['%PDF-'], name, { type: 'application/pdf' })
  fireEvent.change(screen.getByLabelText('PDF file'), { target: { files: [file] } })
}

test('shows which paper an uploaded PDF is', async () => {
  answers = [
    Response.json({ paper: { ...paper, file_name: 'a&b.pdf' }, recognised: true, problem: null }),
  ]
  show()

  choosePdf('a&b.pdf')

  expect(await screen.findByText(/looks like this paper/)).toBeTruthy()
  expect(searches).toEqual(['/api/uploads?name=a%26b.pdf&to=my_papers'])
})

test('lets the user correct a wrong match', async () => {
  answers = [Response.json({ paper, recognised: true, problem: null })]
  show()
  choosePdf('a.pdf')

  fireEvent.click(await screen.findByRole('button', { name: 'Not the right paper?' }))

  expect(screen.getByLabelText('Title or link')).toBeTruthy()
})

test('asks for the title of a PDF it does not recognise', async () => {
  const unknown = { ...paper, title: 'scan', authors: [], file_name: 'scan.pdf' }
  answers = [
    Response.json({ paper: unknown, recognised: false, problem: null }),
    Response.json({ paper: { ...paper, id: 7 }, recognised: true, problem: null }),
  ]
  show()
  choosePdf('scan.pdf')

  fireEvent.change(await screen.findByLabelText('Title or link'), {
    target: { value: 'Clean air' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Find paper' }))

  expect(await screen.findByText(/looks like this paper/)).toBeTruthy()
  expect(searches[1]).toBe('/api/uploads/1/paper')
})
