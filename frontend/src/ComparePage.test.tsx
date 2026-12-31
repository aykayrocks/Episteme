import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { getProfile, type Answer, type Comparison, type Paper, type Profile } from './api.ts'
import { CitedPapersPage } from './CitedPapersPage.tsx'
import { ComparePage } from './ComparePage.tsx'
import { ComparisonPage } from './ComparisonPage.tsx'
import { choose } from './libraryChoices.ts'
import { History, HistoryPage } from './History.tsx'
import { LibraryPage } from './LibraryPage.tsx'
import { LibraryProvider } from './LibraryProvider.tsx'
import { PART_TITLES } from './profileParts.ts'
import { Shelves } from './Shelves.tsx'
import { SideBySide } from './SideBySide.tsx'

function makePaper(id: number, title: string, change: Partial<Paper> = {}): Paper {
  return {
    id,
    doi: null,
    title,
    authors: [],
    year: 2020,
    venue: null,
    abstract: 'We asked students.',
    url: null,
    pdf_url: null,
    free_url: null,
    cited_by_count: 5,
    is_retracted: false,
    file_name: null,
    full_text: 'none',
    is_saved: false,
    is_listed: true,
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
    ...change,
  }
}

const quote = { text: 'We used ANOVA.', page: 3, section: 'methods' }
const comparison: Comparison = {
  id: 4,
  made_at: '2026-12-24T10:00:00Z',
  saved_name: null,
  result: {
    papers: [
      { id: 1, title: 'Sleep', source: 'pdf', field_ids: [27, 28], has_pdf: true },
      { id: 2, title: 'Memory', source: 'abstract', field_ids: [28], has_pdf: false },
    ],
    topics: {
      techniques: [
        {
          name: 'ANOVA',
          mentions: [
            { paper_id: 1, words: 'ANOVA', quotes: [quote], is_exact: true },
            { paper_id: 2, words: 'variance test', quotes: [quote], is_exact: false },
          ],
        },
        {
          name: 'Diary study',
          mentions: [{ paper_id: 1, words: 'diary', quotes: [quote], is_exact: true }],
        },
      ],
      datasets: [],
      metrics: [],
      regions: [],
      assumptions: [],
    },
    model: 'gemini',
  },
}

function makeProfile(kind: Profile['source']['kind'], answers: Record<string, Answer>): Profile {
  const nothing: Answer = { state: 'not_stated', text: '', quotes: [] }
  const all = Object.fromEntries(Object.keys(PART_TITLES).map((part) => [part, nothing]))
  return {
    answers: { ...all, ...answers },
    words: [],
    suggestions: [],
    source: { kind, is_partial: false },
    model: 'gemini',
  }
}

// A tiny backend. A paper gets a profile when the page asks for one. Nothing is saved.
let papers: Paper[]
let sent: string[]
let limitAt: string
let made: Comparison[]
let profiles: Record<number, Profile>

beforeEach(() => {
  papers = [
    makePaper(1, 'Sleep', { has_profile: true, file_name: 'sleep.pdf', full_text: 'yours' }),
    makePaper(2, 'Memory'),
  ]
  sent = []
  limitAt = ''
  made = [comparison]
  profiles = {}
  vi.stubGlobal('fetch', (address: string, options?: RequestInit) => {
    const method = options?.method ?? 'GET'
    if (method !== 'GET') sent.push(`${method} ${address} ${String(options?.body ?? '')}`.trim())
    if (method === 'POST' && address === limitAt) {
      const detail = { code: 'limit_reached', message: 'Used up for today.' }
      return Promise.resolve(Response.json({ detail }, { status: 429 }))
    }
    const id = Number(address.match(/^\/api\/papers\/(\d+)\/profile/)?.[1])
    if (id && method === 'POST') {
      papers = papers.map((one) => (one.id === id ? { ...one, has_profile: true } : one))
    }
    if (id) {
      const paper = papers.find((one) => one.id === id)
      const profile = profiles[id] ?? null
      return Promise.resolve(Response.json({ paper, profile, questions: [] }))
    }
    if (address === '/api/papers') return Promise.resolve(Response.json([]))
    const listed = Number(address.match(/^\/api\/comparison-list\/(\d+)$/)?.[1])
    if (method === 'PUT' && listed) papers = [...papers, makePaper(listed, 'An older study')]
    if (method === 'DELETE' && listed) papers = papers.filter((one) => one.id !== listed)
    if (address.startsWith('/api/comparison-list')) return Promise.resolve(Response.json(papers))
    if (address === '/api/papers/1/references') {
      return Promise.resolve(Response.json([makePaper(9, 'An older study', { is_listed: false })]))
    }
    if (address === '/api/comparisons/saved') {
      const saved = made.filter((one) => one.saved_name !== null)
      return Promise.resolve(
        Response.json(
          saved.map(({ id, saved_name, result }) => ({
            id,
            name: saved_name,
            saved_at: '2026-12-29T10:00:00Z',
            titles: result.papers.map((paper) => paper.title),
          })),
        ),
      )
    }
    const kept = Number(address.match(/^\/api\/comparisons\/(\d+)\/saved$/)?.[1])
    if (kept) {
      const saved_name = method === 'PUT' ? JSON.parse(String(options?.body)).name : null
      made = made.map((one) => (one.id === kept ? { ...one, saved_name } : one))
      return Promise.resolve(Response.json(null))
    }
    if (address === '/api/comparisons') {
      return Promise.resolve(Response.json(method === 'POST' ? comparison : made))
    }
    const deleted = Number(address.match(/^\/api\/comparisons\/(\d+)$/)?.[1])
    if (deleted && method === 'DELETE') {
      made = made.filter((one) => one.id !== deleted)
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    return Promise.resolve(Response.json([]))
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.location.hash = ''
})

const show = (page = <ComparePage />) => render(<LibraryProvider>{page}</LibraryProvider>)

test('says what it costs, makes only the missing profiles, and saves nothing', async () => {
  papers = [...papers, makePaper(4, 'Nothing to read', { abstract: null })]
  show()

  expect(await screen.findByText('This needs 2 Gemini requests')).toBeTruthy()
  expect(screen.getByText(/Cannot be read/)).toBeTruthy()
  const leftOut = screen.getByText('Left out:').closest('p')
  expect(leftOut?.textContent).toContain('Nothing to read')
  expect(sent).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Compare 2 papers' }))

  await waitFor(() => expect(window.location.hash).toBe('#comparison/4'))
  expect(sent).toEqual([
    'POST /api/papers/2/profile?save=false',
    'POST /api/comparisons {"paper_ids":[1,2]}',
  ])
})

test('warns about different fields, and still lets the user compare', async () => {
  papers = [
    makePaper(1, 'Sleep', { field_ids: [27, 28] }),
    makePaper(2, 'Memory', { field_ids: [28] }),
    makePaper(3, 'Dreams', { field_ids: [12] }),
  ]
  show()

  expect(await screen.findByText('These papers are from different fields')).toBeTruthy()
  expect(screen.getByText('Arts and humanities:')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Compare 3 papers' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Take off: Dreams' }))

  // The main fields of the other two differ, but both papers belong to neuroscience.
  await waitFor(() =>
    expect(screen.queryByText('These papers are from different fields')).toBeNull(),
  )
})

test('looks up the field of papers stored earlier', async () => {
  papers = [makePaper(1, 'Sleep', { field_ids: null })]
  show()

  expect(await screen.findByText(/Field unknown/)).toBeTruthy()
  await waitFor(() => expect(sent).toEqual(['POST /api/papers/fields']))
})

test('keeps finished profiles when the allowance runs out', async () => {
  papers = [...papers, makePaper(3, 'Dreams')]
  limitAt = '/api/papers/3/profile?save=false'
  show()
  expect(await screen.findByText('This needs 3 Gemini requests')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Compare 3 papers' }))

  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('It stopped at “Dreams”.')
  expect(screen.getByText('This needs 2 Gemini requests')).toBeTruthy()
})

test('reads three papers at the same time, and compares when all are done', async () => {
  papers = [1, 2, 3, 4, 5].map((id) => makePaper(id, `Paper ${id}`))
  const answer = fetch
  const finish: (() => void)[] = []
  vi.stubGlobal('fetch', async (address: string, options?: RequestInit) => {
    if (address.includes('/profile')) await new Promise<void>((done) => finish.push(done))
    return answer(address, options)
  })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Compare 5 papers' }))

  await screen.findByText(/Finished: 0 of 5/)
  expect(finish).toHaveLength(3)
  finish[0]()
  await screen.findByText(/Finished: 1 of 5/)
  await waitFor(() => expect(finish).toHaveLength(4))
  finish[1]()
  await waitFor(() => expect(finish).toHaveLength(5))
  expect(sent).not.toContain('POST /api/comparisons {"paper_ids":[1,2,3,4,5]}')
  finish.slice(2).forEach((done) => done())

  await waitFor(() => expect(window.location.hash).toBe('#comparison/4'))
  expect(sent.at(-1)).toBe('POST /api/comparisons {"paper_ids":[1,2,3,4,5]}')
})

test('after a problem it starts no more papers, but keeps the ones it is reading', async () => {
  papers = [1, 2, 3, 4, 5].map((id) => makePaper(id, `Paper ${id}`))
  limitAt = '/api/papers/1/profile?save=false'
  const answer = fetch
  const finish: (() => void)[] = []
  vi.stubGlobal('fetch', async (address: string, options?: RequestInit) => {
    if (/\/[23]\/profile/.test(address)) await new Promise<void>((done) => finish.push(done))
    return answer(address, options)
  })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Compare 5 papers' }))
  await waitFor(() => expect(finish).toHaveLength(2))
  finish.forEach((done) => done())

  expect((await screen.findByRole('alert')).textContent).toContain('It stopped at “Paper 1”.')
  expect(sent.filter((one) => one.includes('/profile'))).toHaveLength(3)
  expect(screen.getByText('This needs 4 Gemini requests')).toBeTruthy()
})

test('asks before it deletes a PDF that is not saved', async () => {
  const confirm = vi.fn().mockReturnValue(false)
  vi.stubGlobal('confirm', confirm)
  show()

  fireEvent.click(await screen.findByRole('button', { name: 'Take off: Sleep' }))

  expect(confirm).toHaveBeenCalledOnce()
  expect(sent).toEqual([])
})

test('puts papers that a paper cites on the list', async () => {
  show(<CitedPapersPage paperId={1} />)

  expect((await screen.findByLabelText<HTMLInputElement>(/^Sleep/)).checked).toBe(true)
  fireEvent.click(screen.getByLabelText(/^An older study/))

  expect(await screen.findByText('Go to your comparison list (3 of at most 15)')).toBeTruthy()
  expect(sent).toEqual(['PUT /api/comparison-list/9'])
})

test('shows the papers and quotes behind each bar', async () => {
  render(
    <LibraryProvider>
      <ComparisonPage id={4} />
    </LibraryProvider>,
  )

  fireEvent.click(await screen.findByRole('button', { name: 'Show the counts as charts' }))
  const bar = screen.getByText('ANOVA').closest('details')
  if (!bar) throw new Error('The bar does not open.')
  expect(within(bar).getByTitle('2 of 2 papers')).toBeTruthy()
  expect(within(bar).getByText('Its words: “ANOVA”')).toBeTruthy()
  expect(within(bar).getByText(/summary of it says “variance test”/)).toBeTruthy()
  expect(screen.getByText('Less explored here: 1 method found in only one paper')).toBeTruthy()
})

test('puts the profiles side by side, each answer with its quote', async () => {
  profiles[1] = makeProfile('pdf', {
    methodology: { state: 'found', text: 'Students kept a diary.', quotes: [quote] },
    findings: { state: 'unconfirmed', text: '', quotes: [] },
  })
  profiles[2] = makeProfile('abstract', {})
  show(<ComparisonPage id={4} />)

  const table = await screen.findByRole('table')
  const cells = (part: string) =>
    within(within(table).getByRole('row', { name: new RegExp(`^${part}`) })).getAllByRole('cell')
  expect(within(table).getAllByRole('columnheader').map((one) => one.textContent)).toEqual([
    'Sleep2020',
    'Memory2020 (abstract only)',
  ])
  const [first, second] = cells('How they did it')
  expect(within(first).getByText('Students kept a diary.')).toBeTruthy()
  expect(within(first).getByText('We used ANOVA.')).toBeTruthy()
  expect(within(first).getByRole('link', { name: 'Page 3 of the PDF' })).toBeTruthy()
  expect(second.textContent).toBe('Not stated in the abstract.')
  expect(cells('What they found')[0].textContent).toContain('Not confirmed.')
  expect(within(table).queryByText('What to study next')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show all 11 rows' }))
  expect(within(table).getByText('What to study next')).toBeTruthy()
  expect(sent).toEqual([])
})

test('shows only the chosen papers, but never fewer than two', async () => {
  papers = [...papers, makePaper(3, 'Dreams')]
  profiles[1] = makeProfile('pdf', {})
  const three = [1, 2, 3].map((id) => ({
    ...comparison.result.papers[0],
    id,
    title: ['Sleep', 'Memory', 'Dreams'][id - 1],
  }))
  const profiles3 = new Map([[1, await getProfile(1)]])
  render(<SideBySide papers={three} profiles={profiles3} hasOwnScores={false} />)

  // Papers 2 and 3 have lost their profile.
  expect(await screen.findAllByText(/No profile any more/)).toHaveLength(2)
  fireEvent.click(screen.getByLabelText('Memory'))

  expect(screen.getAllByRole('columnheader')).toHaveLength(2)
  expect(screen.queryByRole('link', { name: 'Memory' })).toBeNull()
  expect(screen.getByLabelText<HTMLInputElement>('Sleep').disabled).toBe(true)
  fireEvent.click(screen.getByLabelText('Memory'))
  expect(screen.getAllByRole('columnheader')).toHaveLength(3)
})

test('can try again when the backend starts late', async () => {
  const working = fetch
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no connection')))
  show()
  const again = await screen.findByRole('button', { name: 'Try again' })

  vi.stubGlobal('fetch', working)
  fireEvent.click(again)

  expect(await screen.findByText('Sleep')).toBeTruthy()
})

test('says which papers it gets in full, and which only have an abstract', async () => {
  papers = [
    makePaper(1, 'Sleep', { full_text: 'online' }),
    makePaper(2, 'Memory', { full_text: 'refused' }),
    makePaper(3, 'Dreams', { full_text: 'online', abstract: null }),
  ]
  show()

  expect(await screen.findAllByText(/Free online: Episteme will get the full paper/)).toHaveLength(2)
  expect(screen.getByText(/Episteme could not download the free PDF/)).toBeTruthy()
  expect(screen.getByText('What does “Abstract only” mean?')).toBeTruthy()
  expect(screen.getByText(/first downloads the free papers for you/)).toBeTruthy()
  expect(screen.queryByText(/Do not send a paper that is secret/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Compare 3 papers' })).toBeTruthy()
})

/** Made on December 1 and the days after. Each has one paper more than the one before. */
function makeHistory(titles: string[]): Comparison[] {
  return titles.map((title, index) => {
    const papers = Array.from({ length: index + 2 }, (_, at) => ({
      ...comparison.result.papers[0],
      id: at + 1,
      title: at === 0 ? title : `Other ${at}`,
    }))
    const made_at = `2026-12-0${index + 1}T10:00:00Z`
    return { id: index + 1, made_at, saved_name: null, result: { ...comparison.result, papers } }
  })
}
const shownHistory = () =>
  within(screen.getByRole('list'))
    .getAllByRole('link')
    .map((link) => link.textContent)

test('shows the five newest comparisons, and a link to all when there are more', async () => {
  made = makeHistory(['A', 'B', 'C', 'D', 'E', 'F'])
  const { unmount } = show(<History />)
  expect((await screen.findByRole('link', { name: 'See the full history' })).getAttribute('href')).toBe(
    '#history',
  )
  expect(shownHistory()).toEqual([
    'F and 6 other papers',
    'E and 5 other papers',
    'D and 4 other papers',
    'C and 3 other papers',
    'B and 2 other papers',
  ])
  unmount()

  made = made.slice(0, 5)
  show(<History />)
  await screen.findByText('A and 1 other paper')
  expect(screen.queryByRole('link', { name: 'See the full history' })).toBeNull()
})

test('sorts the full history, and deletes from it only after a question', async () => {
  made = makeHistory(['Birds', 'Ants', 'Cats'])
  show(<HistoryPage />)
  const sort = await screen.findByLabelText('Sort by')
  const [ants, birds, cats] = ['Ants and 2 other papers', 'Birds and 1 other paper', 'Cats and 3 other papers']
  expect(shownHistory()).toEqual([cats, ants, birds])
  fireEvent.change(sort, { target: { value: 'oldest' } })
  expect(shownHistory()).toEqual([birds, ants, cats])
  fireEvent.change(sort, { target: { value: 'most' } })
  expect(shownHistory()).toEqual([cats, ants, birds])
  fireEvent.change(sort, { target: { value: 'title' } })
  expect(shownHistory()).toEqual([ants, birds, cats])

  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const remove = screen.getByRole('button', { name: `Delete: ${ants}` })
  remove.focus()
  fireEvent.click(remove)
  expect(sent).toEqual([])
  confirm.mockReturnValue(true)
  fireEvent.click(remove)
  await waitFor(() => expect(shownHistory()).toEqual([birds, cats]))
  expect(sent).toEqual(['DELETE /api/comparisons/2'])
  expect(document.activeElement).toBe(screen.getByRole('link', { name: birds }))
  confirm.mockRestore()
})

const openSaveBox = async (button: string) => {
  fireEvent.click(await screen.findByRole('button', { name: button }))
  return within(screen.getByRole('dialog'))
}

test('saves a comparison under a name, changes the name and takes it out again', async () => {
  show(<ComparisonPage id={4} />)
  let box = await openSaveBox('Save this comparison')
  fireEvent.click(box.getByRole('button', { name: 'Save' }))
  expect(box.getByRole('alert').textContent).toBe('Type a name first.')
  expect(sent).toEqual([])
  fireEvent.change(box.getByLabelText('Name'), { target: { value: ' Thesis ' } })
  fireEvent.click(box.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('heading', { name: 'Thesis' })).toBeTruthy()
  expect(sent).toEqual(['PUT /api/comparisons/4/saved {"name":"Thesis"}'])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  box = await openSaveBox('Saved')
  expect(box.getByLabelText<HTMLInputElement>('Name').value).toBe('Thesis')
  fireEvent.change(box.getByLabelText('Name'), { target: { value: 'Chapter 2' } })
  fireEvent.click(box.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('heading', { name: 'Chapter 2' })).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  box = await openSaveBox('Saved')
  fireEvent.click(box.getByRole('button', { name: 'Remove from Saved comparisons' }))
  expect(await screen.findByRole('button', { name: 'Save this comparison' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Chapter 2' })).toBeNull()
  expect(made).toHaveLength(1)
})

test('lists the saved comparisons in My papers', async () => {
  made = makeHistory(['Birds', 'Ants', 'Cats']).map((one) =>
    one.id === 3 ? one : { ...one, saved_name: `Name ${one.id}` },
  )
  show(
    <>
      <Shelves />
      <LibraryPage />
    </>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Saved comparisons 2' }))
  const link = screen.getByRole('link', { name: 'Name 2' })
  expect(link.getAttribute('href')).toBe('#comparison/2')
  expect(screen.getByText('3 papers: Ants; Other 1; and 1 more')).toBeTruthy()

  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  fireEvent.click(screen.getByRole('button', { name: 'Remove: Name 2' }))
  expect(await screen.findByRole('button', { name: 'Saved comparisons 1' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Name 2' })).toBeNull()
  expect(made).toHaveLength(3)
  confirm.mockRestore()
  choose({ view: 'all' })
})

test('the History shows the name of a saved comparison, and says what deleting it does', async () => {
  made = [{ ...comparison, saved_name: 'Thesis' }]
  show(<History />)
  expect(await screen.findByRole('link', { name: 'Thesis' })).toBeTruthy()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  fireEvent.click(screen.getByRole('button', { name: 'Delete: Thesis' }))
  expect(confirm.mock.calls[0][0]).toContain('It also leaves your Saved comparisons.')
  confirm.mockRestore()
})
