import { readAccount } from './account.ts'
import { fetchWithOpenAlex, NoOpenAlex } from './askOpenAlex.ts'
import { fetchSlowly, TooSlow } from './fetchSlowly.ts'
import { askForSearchKey } from './searchKey.ts'
import { neededSources } from './sources.ts'
import { goToSignIn } from './signIn.ts'

// The backend has the same limit in uploads.py.
const LARGEST_PDF = 50 * 1024 * 1024
// The website's host accepts no larger request. It must match the backend's upload_pieces.py.
const LARGEST_PIECE = 4 * 1024 * 1024
const TOO_LARGE = 'This PDF is larger than 50 MB, which is the limit.'
const stopped = () =>
  readAccount().is_online
    ? 'Your browser lost the connection to Episteme. Try again in a minute.'
    : 'Episteme has stopped. Start it again, then try once more.'

const TOO_SLOW =
  'Google’s AI is very busy, and this took too long. Try again in a few minutes.'

const NO_OPENALEX =
  'Your browser could not reach OpenAlex, where the papers come from. Check your internet connection, or turn off your ad blocker for this page.'

/** One of the user's own notes. A note from before a paper could have several has no date. */
export type Note = { id: number; text: string; written_at: string | null }

/** One paper. It must match the PaperReply class in the backend's search.py. */
export type Paper = {
  id: number
  doi: string | null
  title: string
  authors: string[]
  year: number | null
  venue: string | null
  abstract: string | null
  // The website that gave the abstract, if it was not OpenAlex.
  abstract_from: string | null
  url: string | null
  pdf_url: string | null
  // A web page with a free copy. Often Episteme knows one without knowing a PDF.
  free_url: string | null
  cited_by_count: number | null
  is_retracted: boolean
  // The main field first. fields.ts has the names. null means that nobody looked it up yet.
  field_ids: number[] | null
  // Where OpenAlex found the paper. sources.ts has the names. null means that nobody asked yet.
  indexed_in: string[] | null
  // null for a paper that Episteme has only as text, without a PDF.
  file_name: string | null
  // Where the whole text comes from. "yours": the user's PDF. "found": a PDF that Episteme
  // downloaded. "online": a free copy that it will try to download. "refused": it tried, and no
  // website gave the PDF. "none": no free copy is known.
  full_text: 'yours' | 'found' | 'online' | 'refused' | 'none'
  is_saved: boolean
  // On the comparison list. That has nothing to do with being saved.
  is_listed: boolean
  collection_ids: number[]
  has_profile: boolean
  /** The newest first. */
  notes: Note[]
  saved_method: Answer | null
  tags: string[]
  // null means that the user did not plan to read it.
  reading_status: ReadingStatus | null
  // When the status last changed.
  reading_since: string | null
}

export type ReadingStatus = 'to_read' | 'reading' | 'finished'

export type CitationFormat = 'apa' | 'bibtex' | 'ris'

/** It must match the CitationReply class in the backend's citations.py. */
export type Citations = {
  text: string
  // Titles of papers whose authors or year are not known.
  incomplete: string[]
  problem: string | null
}

export type Quote = { text: string; page: number | null; section: string }

export type Answer = {
  // "unconfirmed" means that the AI's quote is not in the paper, so we do not show its answer.
  state: 'found' | 'not_stated' | 'unconfirmed'
  text: string
  quotes: Quote[]
}

/** What the AI read. It must match the Source class in the backend's profile.py. */
type Source = { kind: 'pdf' | 'text' | 'abstract'; is_partial: boolean }

export type Question = { text: string; answer: Answer; source: Source }

export type Profile = {
  answers: Record<string, Answer>
  words: { word: string; meaning: string }[]
  suggestions: string[]
  source: Source
  model: string
}

export type ProfileReply = {
  paper: Paper
  profile: Profile | null
  questions: Question[]
  is_outdated: boolean
}

/** One thing, such as "ANOVA", and every paper that has it. */
export type SharedItem = {
  name: string
  // is_exact false means that these are the AI's words, and the paper may use others.
  mentions: { paper_id: number; words: string; quotes: Quote[]; is_exact: boolean }[]
}

/** It must match the ComparisonReply class in the backend's compare.py. */
export type Comparison = {
  id: number
  made_at: string
  // null means that the user did not save it.
  saved_name: string | null
  result: {
    papers: {
      id: number
      title: string
      source: 'pdf' | 'text' | 'abstract'
      field_ids: number[] | null
      has_pdf: boolean
    }[]
    topics: Record<string, SharedItem[]>
    model: string
  }
}

/** Papers behind a number. `paper` is a place in the list of papers of the report. */
export type TrendEvidence = { paper: number; quotes: string[] }

/** One method, dataset, theme or country, and how many papers of each period mention it. */
export type TrendRow = {
  name: string
  count: number
  periods: number[]
  change: 'up' | 'down' | null
  evidence: TrendEvidence[]
}

export type TrendCell = { first: string; second: string; count: number; evidence: TrendEvidence[] }

export type TrendIdea = {
  kind: 'asked' | 'combination' | 'new_method' | 'place'
  names: string[]
  // Explained in the backend's trends_ideas.py.
  counts: [number, number]
  similar: string[]
  // Explained in the backend's trends_check.py.
  in_openalex: number | null
  expected: number | null
  earlier: number | null
  evidence: TrendEvidence[]
}

export type TrendPaper = {
  openalex_id: string
  title: string
  year: number
  cited_by_count: number
}

export type TrendReportLine = {
  id: number
  words: string
  field: number | null
  years: number
  made_at: string
}

/** It must match the ReportReply class in the backend's trends.py. */
export type TrendReport = TrendReportLine & {
  result: {
    total: number
    // `share` is of every 100,000 papers in OpenAlex from that year.
    years: { year: number; papers: number; share: number }[]
    author_countries: [string, number][]
    periods: { year_from: number; year_to: number; papers: number }[]
    papers: TrendPaper[]
    methods: TrendRow[]
    rare_methods: TrendRow[]
    datasets: TrendRow[]
    themes: TrendRow[]
    places: TrendRow[]
    papers_with_place: number
    grid: TrendCell[]
    ideas: TrendIdea[]
    // null means that the report is from before Episteme checked its ideas in all of OpenAlex.
    ideas_dropped: number | null
    ideas_unchecked: number
    questions: TrendEvidence[]
  }
}

/** The page calls this a list. */
export type Collection = {
  id: number
  name: string
  description: string | null
}

/** A possible gap that the user saved. It must match the Gap class in the backend's gaps.py. */
export type Gap = {
  title: string
  why: string
  question: string
  comparison_id: number
  /**
   * "papers": what no paper did. "authors": what the authors of one paper say. Then the title is the
   * paper's, the question is what to study next, and why is what the study left out.
   */
  kind: 'papers' | 'authors'
  proof: { paper_id: number; title: string; quotes: Quote[] }[]
}

/** A saved comparison, as in the backend's SavedReply class. */
export type SavedComparison = { id: number; name: string; saved_at: string; titles: string[] }

export type SavedGap = Gap & { id: number }

export type SearchReply = {
  found_by: 'words' | 'link'
  total: number
  has_more: boolean
  // Few titles had all the words, so the backend looked in the abstracts too.
  in_abstracts: boolean
  papers: Paper[]
}

export type UploadReply = {
  paper: Paper
  // False means that the backend could not tell which paper this is.
  recognised: boolean
  problem: string | null
}

/** Stands in a text for a symbol that Episteme could not read. See the backend's symbols.py. */
export const UNREADABLE = '\ufffd'

export type PaperText = {
  title: string
  page_count: number
  pages: { number: number; before: string; paragraphs: string[] }[]
}

/** It must match the FreePdfReply class in the backend's full_text.py. */
export type FreePdf = { title: string; known: string; address: string | null }

export type SearchForm = {
  words: string
  by: 'words' | 'meaning'
  author: string
  yearFrom: string
  yearTo: string
  sort: string
  kind: string
  field: string
  // The ticked boxes under "Show papers from". sources.ts explains them.
  sources: string[]
  hasPdf: boolean
  hasAbstract: boolean
}

/** A problem the backend explained in words that the user can read. */
export class Problem extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

/** Two forms with the same address find the same papers. */
export function searchAddress(form: SearchForm, page: number): string {
  const params = new URLSearchParams({ q: form.words, page: String(page) })
  if (form.by === 'meaning') params.set('by', 'meaning')
  if (form.author.trim()) params.set('author', form.author)
  if (form.yearFrom) params.set('year_from', form.yearFrom)
  if (form.yearTo) params.set('year_to', form.yearTo)
  if (form.sort !== 'best') params.set('sort', form.sort)
  if (form.kind) params.set('kind', form.kind)
  if (form.field) params.set('field', form.field)
  for (const source of neededSources(form.sources)) params.append('source', source)
  if (form.hasPdf) params.set('has_pdf', 'true')
  if (form.hasAbstract) params.set('has_abstract', 'true')
  return `/api/search?${params}`
}

export const searchPapers = (form: SearchForm, page: number) =>
  ask<SearchReply>(searchAddress(form, page))

export type UploadPlace = 'my_papers' | 'comparison_list'

/** Keep a PDF, either in My papers or only on the comparison list. */
export const uploadPdf = (file: File, to: UploadPlace) =>
  sendPdf<UploadReply>('POST', `/api/uploads?${new URLSearchParams({ name: file.name, to })}`, file)

/**
 * Add the user's own PDF to a paper. The backend refuses with the code "unsure" if the PDF looks
 * like another paper, unless the user is sure.
 */
export function addPdf(paperId: number, file: File, isSure: boolean): Promise<Paper> {
  const params = new URLSearchParams({ name: file.name, is_sure: String(isSure) })
  return sendPdf('PUT', `/api/papers/${paperId}/pdf?${params}`, file)
}

async function sendPdf<Reply>(method: string, address: string, file: File): Promise<Reply> {
  if (file.size > LARGEST_PDF) throw new Problem('too_large', TOO_LARGE)
  const headers = { 'Content-Type': 'application/pdf' }
  if (!readAccount().is_online || file.size <= LARGEST_PIECE) {
    return ask(address, { method, headers, body: file })
  }

  // The backend checks this too, but only after all pieces are there.
  if (!(await file.slice(0, 1024).text()).includes('%PDF-')) {
    throw new Problem('not_a_pdf', 'This file is not a PDF, or it is damaged.')
  }
  const ticket = crypto.randomUUID()
  const count = Math.ceil(file.size / LARGEST_PIECE)
  for (let number = 0; number < count; number += 1) {
    const piece = file.slice(number * LARGEST_PIECE, (number + 1) * LARGEST_PIECE)
    await ask(`/api/upload-pieces/${ticket}/${number}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: piece,
    })
  }
  return ask(`${address}&${new URLSearchParams({ ticket, count: String(count) })}`, { method, headers })
}

export const listSavedPapers = () => ask<Paper[]>('/api/papers')

export const savePaper = (id: number) => ask<Paper>(`/api/papers/${id}/saved`, { method: 'PUT' })

export const removePaper = (id: number) =>
  ask<Paper>(`/api/papers/${id}/saved`, { method: 'DELETE' })

export const listComparisonList = () => ask<Paper[]>('/api/comparison-list')

export const addToComparison = (id: number) =>
  ask<Paper>(`/api/comparison-list/${id}`, { method: 'PUT' })

export const takeOffComparison = (id: number) =>
  ask<null>(`/api/comparison-list/${id}`, { method: 'DELETE' })

export const emptyComparisonList = () => ask<null>('/api/comparison-list', { method: 'DELETE' })

export const listCollections = () => ask<Collection[]>('/api/collections')

export const createCollection = (name: string) =>
  ask<Collection>('/api/collections', withJson('POST', { name }))

export const changeCollection = (id: number, name: string, description: string) =>
  ask<Collection>(`/api/collections/${id}`, withJson('PUT', { name, description }))

export const deleteCollection = (id: number) =>
  ask<null>(`/api/collections/${id}`, { method: 'DELETE' })

export const addToCollection = (collectionId: number, paperId: number) =>
  ask<Paper>(`/api/collections/${collectionId}/papers/${paperId}`, { method: 'PUT' })

export const takeFromCollection = (collectionId: number, paperId: number) =>
  ask<Paper>(`/api/collections/${collectionId}/papers/${paperId}`, { method: 'DELETE' })

/** Find an address of the free PDF that works now. */
export const findFreePdf = (paperId: number) => ask<FreePdf>(`/api/papers/${paperId}/free-pdf`)

export const readPdfText = (paperId: number) => ask<PaperText>(`/api/uploads/${paperId}/text`)

/** Say which paper a PDF is, with its title, a link or a DOI. */
export function correctPdf(paperId: number, text: string): Promise<UploadReply> {
  return ask(`/api/uploads/${paperId}/paper`, withJson('PUT', { text }))
}

export const getProfile = (paperId: number) => ask<ProfileReply>(`/api/papers/${paperId}/profile`)

export const makeProfile = (paperId: number) =>
  ask<ProfileReply>(`/api/papers/${paperId}/profile`, { method: 'POST' }, fetchSlowly)

/** Make a profile for a comparison. It does not put the paper in My papers. */
export const makeUnsavedProfile = (paperId: number) =>
  ask<ProfileReply>(`/api/papers/${paperId}/profile?save=false`, { method: 'POST' }, fetchSlowly)

export const askQuestion = (paperId: number, text: string) =>
  ask<ProfileReply>(`/api/papers/${paperId}/questions`, withJson('POST', { text }), fetchSlowly)

export const forgetQuestion = (paperId: number, text: string) =>
  ask<ProfileReply>(`/api/papers/${paperId}/questions?${new URLSearchParams({ text })}`, {
    method: 'DELETE',
  })

export const addNote = (paperId: number, text: string) =>
  ask<Paper>(`/api/papers/${paperId}/notes`, withJson('POST', { text }))

export const changeNote = (paperId: number, noteId: number, text: string) =>
  ask<Paper>(`/api/papers/${paperId}/notes/${noteId}`, withJson('PUT', { text }))

export const deleteNote = (paperId: number, noteId: number) =>
  ask<Paper>(`/api/papers/${paperId}/notes/${noteId}`, { method: 'DELETE' })

/** Replace all tags of a paper. */
export const setTags = (paperId: number, tags: string[]) =>
  ask<Paper>(`/api/papers/${paperId}/tags`, withJson('PUT', { tags }))

export const setReading = (paperId: number, status: ReadingStatus | null) =>
  ask<Paper>(`/api/papers/${paperId}/reading`, withJson('PUT', { status }))

export const citePapers = (paperIds: number[], format: CitationFormat) =>
  ask<Citations>('/api/citations', withJson('POST', { paper_ids: paperIds, format }))

export const saveMethod = (paperId: number) =>
  ask<Paper>(`/api/papers/${paperId}/saved-method`, { method: 'PUT' })

export const forgetMethod = (paperId: number) =>
  ask<Paper>(`/api/papers/${paperId}/saved-method`, { method: 'DELETE' })

/** Look up the field of stored papers that do not have one yet. */
export const findMissingFields = () => ask<null>('/api/papers/fields', { method: 'POST' })

export const listReferences = (paperId: number) => ask<Paper[]>(`/api/papers/${paperId}/references`)

/** Papers about the same thing that have a free PDF, the closest first. It takes one search. */
export const listSimilar = (paperId: number) => ask<Paper[]>(`/api/papers/${paperId}/similar`)

export const listComparisons = () => ask<Comparison[]>('/api/comparisons')

/** Every paper needs a profile first. */
export const comparePapers = (paperIds: number[]) =>
  ask<Comparison>('/api/comparisons', withJson('POST', { paper_ids: paperIds }), fetchSlowly)

export const deleteComparison = (id: number) =>
  ask<null>(`/api/comparisons/${id}`, { method: 'DELETE' })

/** The last saved first. */
export const listSavedComparisons = () => ask<SavedComparison[]>('/api/comparisons/saved')

/** Saving it again changes only its name. */
export const saveComparison = (id: number, name: string) =>
  ask<SavedComparison>(`/api/comparisons/${id}/saved`, withJson('PUT', { name }))

/** It stays in the History. */
export const forgetComparison = (id: number) =>
  ask<null>(`/api/comparisons/${id}/saved`, { method: 'DELETE' })

/** The newest first. */
export const listGaps = () => ask<SavedGap[]>('/api/gaps')

export const saveGap = (gap: Gap) => ask<SavedGap>('/api/gaps', withJson('POST', gap))

export const forgetGap = (id: number) => ask<null>(`/api/gaps/${id}`, { method: 'DELETE' })

export const listTrendReports = () => ask<TrendReportLine[]>('/api/trends')

export const getTrendReport = (id: number) => ask<TrendReport>(`/api/trends/${id}`)

export const makeTrendReport = (words: string, field: string, years: number) =>
  ask<TrendReport>(
    '/api/trends',
    withJson('POST', { words, field: field ? Number(field) : null, years }),
    fetchSlowly,
  )

export const deleteTrendReport = (id: number) => ask<null>(`/api/trends/${id}`, { method: 'DELETE' })

/** Get the full details of one paper by its OpenAlex ID, such as W2741809807. */
export async function findPaper(openalexId: string): Promise<Paper> {
  const params = new URLSearchParams({ q: `https://openalex.org/${openalexId}` })
  return (await ask<SearchReply>(`/api/search?${params}`)).papers[0]
}

/** Who uses Episteme. On the user's own computer there are no accounts, and is_online is false. */
export type Account = {
  is_online: boolean
  is_signed_in: boolean
  name: string
  email: string
  /** Where people can write to about the website. */
  contact: string
  /** Free uses of the AI that are left. 0 for someone with a key of their own. */
  tries_left: number
}

export const getAccount = () => ask<Account>('/api/account')

export const signOut = () => ask<null>('/api/sign-out', { method: 'POST' })

/** Deletes it for good. */
export const deleteAccount = () => ask<null>('/api/account', { method: 'DELETE' })

/** Say that the person is 18 or older and knows what happens to the text. */
export const acceptTryRules = () => ask<null>('/api/tries/rules', withJson('PUT', { is_adult: true }))

export type Service = 'openalex' | 'gemini' | 'groq'

export async function isKeySaved(service: Service): Promise<boolean> {
  return (await ask<{ saved: boolean }>(`/api/keys/${service}`)).saved
}

/** Who made the AI model that wrote something. */
export const makerOf = (model: string) => (model.startsWith('openai/') ? 'Groq’s' : 'Google’s')

export async function saveKey(service: Service, key: string): Promise<void> {
  await ask(`/api/keys/${service}`, withJson('PUT', { key }))
}

export const forgetKey = (service: Service) =>
  ask<{ saved: boolean }>(`/api/keys/${service}`, { method: 'DELETE' })

/** Whether short texts may go to Groq when Gemini is slow. Adding a key turns it on. */
export const isGroqUsed = async () => (await ask<{ on: boolean }>('/api/settings/groq')).on

export const allowGroq = async () =>
  (await ask<{ on: boolean }>('/api/settings/groq', withJson('PUT', { on: true }))).on

function withJson(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

/** Pass fetchSlowly as send for everything that waits for the AI. */
async function ask<Reply>(
  address: string,
  options?: RequestInit,
  send?: typeof fetchSlowly,
): Promise<Reply> {
  let response: Response
  try {
    response = await fetchWithOpenAlex(address, options, send)
  } catch (error) {
    if (error instanceof NoOpenAlex) throw new Problem('unreachable', NO_OPENALEX)
    if (error instanceof TooSlow) throw new Problem('too_slow', TOO_SLOW)
    throw new Problem('unreachable', stopped())
  }
  // 204 means that it worked and there is nothing to send back.
  if (response.status === 204) return null as Reply
  if (response.ok) return (await response.json()) as Reply

  const body = (await response.json().catch(() => null)) as {
    detail?: { code?: string; message?: string }
  } | null
  if (body?.detail?.code && body.detail.message) {
    // Only the website says this. Whatever the user wanted to save, they have to sign in first.
    if (body.detail.code === 'sign_in') goToSignIn()
    // With a key of their own, the user gets what they asked for after all.
    if (body.detail.code === 'searches_over' && (await askForSearchKey())) {
      return ask(address, options, send)
    }
    throw new Problem(body.detail.code, body.detail.message)
  }
  if (response.status === 502) {
    throw new Problem('unreachable', stopped())
  }
  if (response.status === 422) {
    throw new Problem('invalid', 'Check what you typed. Years need four digits.')
  }
  throw new Problem(
    'unknown',
    readAccount().is_online
      ? 'Something went wrong in Episteme. Try again in a minute.'
      : 'Something went wrong. The window that Episteme runs in shows the reason.',
  )
}
