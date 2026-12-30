import type { Collection, Comparison, Gap, Paper, ProfileReply, SavedComparison, SavedGap, SearchReply } from '../src/api.ts'
import { loadTexts, loadTrends, samples, type SamplePaper } from './samples.ts'

// Stands in for the Python backend. It answers the same requests, from recorded samples, and keeps
// what the visitor does in memory. A reload starts again.

/** What the visitor did with one paper. */
type Usage = {
  // A higher number is later. null means not saved, or not on the comparison list.
  savedAt: number | null
  listedAt: number | null
  hasProfile: boolean
  questions: string[]
  collectionIds: number[]
} & Pick<
  Paper,
  'notes' | 'saved_method' | 'tags' | 'reading_status' | 'reading_since'
>

type Handler = (request: {
  ids: number[]
  params: URLSearchParams
  body: Record<string, unknown>
}) => unknown

// The backend has the same limit in compare_list.py.
const MOST_LISTED = 15
const SMALL_WORDS = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'on', 'the', 'to', 'with'])

class Refusal extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** Answer every request to /api from now on. Other requests go out as usual. */
export function startBackend() {
  const answer = createBackend()
  const realFetch = window.fetch.bind(window)
  window.fetch = (input, options) =>
    typeof input === 'string' && input.startsWith('/api/')
      ? answer(input, options)
      : realFetch(input, options)
}

/** Links to a PDF on the user's computer lead to the same PDF on the publisher's website. */
export function openRealPdfs() {
  function correct(event: Event) {
    const link = event.target instanceof Element ? event.target.closest('a') : null
    const match = link?.getAttribute('href')?.match(/^\/api\/uploads\/(\d+)\/pdf(#.*)?$/)
    const address = samples.papers.find((one) => one.id === Number(match?.[1]))?.pdf_url
    if (link && address) link.href = address + (match?.[2] ?? '')
  }
  // Before the browser follows the link, and before it shows a menu for it.
  document.addEventListener('pointerdown', correct, true)
  document.addEventListener('click', correct, true)
}

export function createBackend() {
  const papers = new Map(samples.papers.map((paper) => [paper.id, paper]))
  const usages = new Map<number, Usage>()
  let collections: Collection[] = []
  let comparisons: Comparison[] = [{ ...samples.comparison, saved_name: null }]
  // When each saved comparison was saved.
  const savedAt = new Map<number, string>()
  let gaps: SavedGap[] = []
  let hasTrends = true
  // Later numbers must not meet the ID of a recorded comparison.
  let clock = samples.comparison.id

  function describeSaved({ id, saved_name, result }: Comparison): SavedComparison {
    const titles = result.papers.map((paper) => paper.title)
    return { id, name: saved_name ?? '', saved_at: savedAt.get(id) ?? '', titles }
  }

  function usageOf(id: number): Usage {
    if (!papers.has(id)) throw new Refusal(404, 'not_found', 'The demo does not have this paper.')
    const known = usages.get(id)
    if (known) return known
    const fresh: Usage = {
      savedAt: null,
      listedAt: null,
      hasProfile: false,
      questions: [],
      collectionIds: [],
      notes: [],
      saved_method: null,
      tags: [],
      reading_status: null,
      reading_since: null,
    }
    usages.set(id, fresh)
    return fresh
  }

  function keep(id: number): Usage {
    const mine = usageOf(id)
    mine.savedAt ??= ++clock
    return mine
  }

  function show(id: number): Paper {
    const { savedAt, listedAt, hasProfile, questions: _, collectionIds, ...mine } = usageOf(id)
    const { openalex_id: _id, licence: _licence, citations: _citations, ...facts } = papers.get(id)!
    return {
      ...facts,
      ...mine,
      free_url: null,
      file_name: hasProfile ? samples.profiles[id].file_name : null,
      full_text: hasProfile ? 'found' : facts.pdf_url ? 'online' : 'none',
      is_saved: savedAt !== null,
      is_listed: listedAt !== null,
      collection_ids: collectionIds,
      has_profile: hasProfile,
    }
  }

  function showProfile(id: number): ProfileReply {
    const { hasProfile, questions } = usageOf(id)
    if (!hasProfile) return { paper: show(id), profile: null, questions: [], is_outdated: false }
    const recorded = samples.profiles[id]
    return {
      paper: show(id),
      // Only the questions that we have an answer to.
      profile: { ...recorded.profile, suggestions: recorded.questions.map((one) => one.text) },
      questions: questions.flatMap((text) => recorded.questions.filter((one) => one.text === text)),
      is_outdated: false,
    }
  }

  function inOrder(place: 'savedAt' | 'listedAt'): Paper[] {
    return [...usages]
      .filter(([, one]) => one[place] !== null)
      .toSorted(([, a], [, b]) => a[place]! - b[place]!)
      .map(([id]) => show(id))
  }

  /** Like the real one, forget the profile of a paper that is neither saved nor listed. */
  function takeOff(id: number) {
    const mine = usageOf(id)
    mine.listedAt = null
    if (mine.savedAt === null) mine.hasProfile = false
  }

  function nameCollection(id: number | null, body: Record<string, unknown>): Collection {
    const name = String(body.name).trim()
    const isTaken = collections.some(
      (one) => one.id !== id && one.name.toLowerCase() === name.toLowerCase(),
    )
    if (isTaken) {
      throw new Refusal(409, 'name_taken', `You already have a list called “${name}”.`)
    }
    const description = String(body.description ?? '').trim() || null
    const collection = { id: id ?? ++clock, name, description }
    collections = [...collections.filter((one) => one.id !== id), collection].toSorted((a, b) =>
      a.name.localeCompare(b.name),
    )
    return collection
  }

  const handlers: Record<string, Handler> = {
    'GET /api/health': () => ({ status: 'healthy', database: 'connected', schema_version: null }),
    'GET /api/account': () => ({ is_online: false, is_signed_in: false }),
    'GET /api/keys/groq': () => ({ saved: false }),
    'GET /api/settings/groq': () => ({ on: false }),
    'PUT /api/settings/groq': () => {
      throw new Refusal(409, 'not_in_demo', 'The demo asks no AI, so this does nothing here.')
    },
    'GET /api/keys/:name': () => ({ saved: true }),
    'PUT /api/keys/:name': () => {
      throw new Refusal(409, 'not_in_demo', 'The demo needs no key. Yours was not saved or sent.')
    },
    'GET /api/search': ({ params }) => search(params, show),

    'GET /api/papers': () => inOrder('savedAt').toReversed(),
    'POST /api/papers/fields': () => null,
    'PUT /api/papers/:id/saved': ({ ids: [id] }) => {
      keep(id)
      return show(id)
    },
    'DELETE /api/papers/:id/saved': ({ ids: [id] }) => {
      const { listedAt, hasProfile } = usageOf(id)
      usages.delete(id)
      Object.assign(usageOf(id), { listedAt, hasProfile: hasProfile && listedAt !== null })
      return show(id)
    },
    'POST /api/papers/:id/notes': ({ ids: [id], body }) => {
      const note = { id: ++clock, text: String(body.text).trim(), written_at: new Date().toISOString() }
      const mine = keep(id)
      mine.notes = [note, ...mine.notes]
      return show(id)
    },
    'PUT /api/papers/:id/notes/:id': ({ ids: [id, noteId], body }) => {
      const mine = usageOf(id)
      const text = String(body.text).trim()
      mine.notes = mine.notes.map((note) => (note.id === noteId ? { ...note, text } : note))
      return show(id)
    },
    'DELETE /api/papers/:id/notes/:id': ({ ids: [id, noteId] }) => {
      const mine = usageOf(id)
      mine.notes = mine.notes.filter((note) => note.id !== noteId)
      return show(id)
    },
    'PUT /api/papers/:id/tags': ({ ids: [id], body }) => {
      const tags = (body.tags as string[]).map((tag) => tag.trim())
      keep(id).tags = [...new Set(tags)].toSorted((a, b) => a.localeCompare(b))
      return show(id)
    },
    'PUT /api/papers/:id/reading': ({ ids: [id], body }) => {
      const mine = keep(id)
      const status = body.status as Paper['reading_status']
      if (status !== mine.reading_status) {
        mine.reading_since = status && new Date().toISOString()
      }
      mine.reading_status = status
      return show(id)
    },
    'PUT /api/papers/:id/saved-method': ({ ids: [id] }) => {
      keep(id).saved_method = samples.profiles[id].profile.answers.methodology
      return show(id)
    },
    'DELETE /api/papers/:id/saved-method': ({ ids: [id] }) => {
      usageOf(id).saved_method = null
      return show(id)
    },

    'GET /api/papers/:id/profile': ({ ids: [id] }) => showProfile(id),
    'POST /api/papers/:id/profile': ({ ids: [id], params }) => {
      if (!samples.profiles[id]) {
        const message =
          'The demo has no AI behind it, only recorded answers, and none for this paper. ' +
          'My papers has some that do.'
        throw new Refusal(409, 'not_in_demo', message)
      }
      usageOf(id).hasProfile = true
      if (params.get('save') !== 'false') keep(id)
      return showProfile(id)
    },
    'PUT /api/papers/:id/pdf': () => {
      const message = 'The demo cannot read PDFs. Yours was not saved or sent. Episteme itself can.'
      throw new Refusal(409, 'not_in_demo', message)
    },
    'POST /api/papers/:id/questions': ({ ids: [id], body }) => {
      const text = String(body.text)
      if (!samples.profiles[id]?.questions.some((one) => one.text === text)) {
        const message =
          'The demo has no AI behind it, so it cannot answer new questions. ' +
          'It has recorded answers to the suggested ones.'
        throw new Refusal(409, 'not_in_demo', message)
      }
      const mine = keep(id)
      mine.questions = [text, ...mine.questions.filter((one) => one !== text)]
      return showProfile(id)
    },
    'DELETE /api/papers/:id/questions': ({ ids: [id], params }) => {
      const mine = usageOf(id)
      mine.questions = mine.questions.filter((one) => one !== params.get('text'))
      return showProfile(id)
    },
    'GET /api/papers/:id/similar': () => {
      const message = 'The demo cannot look for similar papers. Episteme finds them in OpenAlex.'
      throw new Refusal(409, 'not_in_demo', message)
    },
    'GET /api/papers/:id/references': ({ ids: [id] }) => {
      const cited = samples.references[id] ?? []
      if (cited.length === 0) {
        const message = 'The demo does not have the papers that this one cites. Episteme lists them.'
        throw new Refusal(409, 'not_in_demo', message)
      }
      return cited.map(show)
    },
    'GET /api/papers/:id/free-pdf': ({ ids: [id] }) => {
      const { title, pdf_url } = show(id)
      if (!pdf_url) throw new Refusal(404, 'no_free_pdf', 'This paper has no free copy online.')
      return { title, known: pdf_url, address: pdf_url }
    },
    'GET /api/uploads/:id/text': async ({ ids: [id] }) => {
      const text = (await loadTexts())[id]
      if (!text) throw new Refusal(404, 'not_found', 'The demo does not have this text.')
      return text
    },
    'POST /api/uploads': () => {
      const message =
        'The demo cannot read your own PDF. Episteme does that on your computer. ' +
        'Your file was not sent anywhere.'
      throw new Refusal(409, 'not_in_demo', message)
    },

    'GET /api/collections': () => collections,
    'POST /api/collections': ({ body }) => nameCollection(null, body),
    'PUT /api/collections/:id': ({ ids: [id], body }) => nameCollection(id, body),
    'DELETE /api/collections/:id': ({ ids: [id] }) => {
      collections = collections.filter((one) => one.id !== id)
      for (const mine of usages.values()) {
        mine.collectionIds = mine.collectionIds.filter((one) => one !== id)
      }
      return null
    },
    'PUT /api/collections/:id/papers/:id': ({ ids: [collectionId, id] }) => {
      const mine = keep(id)
      mine.collectionIds = [...new Set([...mine.collectionIds, collectionId])]
      return show(id)
    },
    'DELETE /api/collections/:id/papers/:id': ({ ids: [collectionId, id] }) => {
      const mine = usageOf(id)
      mine.collectionIds = mine.collectionIds.filter((one) => one !== collectionId)
      return show(id)
    },

    'GET /api/comparison-list': () => inOrder('listedAt'),
    'PUT /api/comparison-list/:id': ({ ids: [id] }) => {
      if (usageOf(id).listedAt === null && inOrder('listedAt').length >= MOST_LISTED) {
        const message = `Your comparison list is full. It holds ${MOST_LISTED} papers.`
        throw new Refusal(409, 'list_full', message)
      }
      usageOf(id).listedAt ??= ++clock
      return show(id)
    },
    'DELETE /api/comparison-list/:id': ({ ids: [id] }) => {
      takeOff(id)
      return null
    },
    'DELETE /api/comparison-list': () => {
      for (const id of usages.keys()) takeOff(id)
      return null
    },
    'GET /api/comparisons': () => comparisons,
    'POST /api/comparisons': ({ body }) => {
      const result = compareSome(body.paper_ids as number[])
      const made_at = new Date().toISOString()
      const comparison = { id: ++clock, made_at, saved_name: null, result }
      comparisons = [comparison, ...comparisons]
      return comparison
    },
    'GET /api/comparisons/saved': () =>
      comparisons
        .filter((one) => one.saved_name !== null)
        .map(describeSaved)
        .toSorted((a, b) => Date.parse(b.saved_at) - Date.parse(a.saved_at)),
    'PUT /api/comparisons/:id/saved': ({ ids: [id], body }) => {
      const saved_name = String(body.name)
      comparisons = comparisons.map((one) => (one.id === id ? { ...one, saved_name } : one))
      const saved = comparisons.find((one) => one.id === id)
      if (!saved) throw new Refusal(404, 'not_found', 'This comparison no longer exists.')
      if (!savedAt.has(id)) savedAt.set(id, new Date().toISOString())
      return describeSaved(saved)
    },
    'DELETE /api/comparisons/:id/saved': ({ ids: [id] }) => {
      comparisons = comparisons.map((one) => (one.id === id ? { ...one, saved_name: null } : one))
      savedAt.delete(id)
      return null
    },
    'DELETE /api/comparisons/:id': ({ ids: [id] }) => {
      comparisons = comparisons.filter((one) => one.id !== id)
      return null
    },
    'GET /api/gaps': () => gaps,
    'POST /api/gaps': ({ body }) => {
      const gap = { ...(body as Gap), id: ++clock }
      gaps = [gap, ...gaps]
      return gap
    },
    'DELETE /api/gaps/:id': ({ ids: [id] }) => {
      gaps = gaps.filter((one) => one.id !== id)
      return null
    },
    'GET /api/trends': async () => {
      const { result: _, ...line } = (await loadTrends()).report
      return hasTrends ? [line] : []
    },
    'GET /api/trends/:id': async ({ ids: [id] }) => {
      const { report } = await loadTrends()
      if (!hasTrends || report.id !== id) {
        throw new Refusal(404, 'not_found', 'This report no longer exists.')
      }
      return report
    },
    'POST /api/trends': async ({ body }) => {
      const { report } = await loadTrends()
      const isRecorded =
        String(body.words).trim().toLowerCase() === report.words &&
        body.field === report.field &&
        body.years === report.years
      if (!isRecorded) {
        const message =
          `The demo has one recorded report: “${report.words}”, in any field, for the last ` +
          `${report.years} years. Episteme itself can explore any topic.`
        throw new Refusal(409, 'not_in_demo', message)
      }
      hasTrends = true
      return report
    },
    'DELETE /api/trends/:id': () => {
      hasTrends = false
      return null
    },
    'POST /api/citations': ({ body }) => cite(body.paper_ids as number[], body.format as Format),
  }

  const routes = Object.entries(handlers).map(([route, handle]) => {
    const [method, address] = route.split(' ')
    const pattern = address.replaceAll(':id', '(\\d+)').replaceAll(':name', '\\w+')
    return { method, address: new RegExp(`^${pattern}$`), handle }
  })

  async function answer(address: string, options: RequestInit = {}): Promise<Response> {
    const { pathname, searchParams: params } = new URL(address, 'https://demo.invalid')
    try {
      for (const route of routes) {
        const match = pathname.match(route.address)
        if (match && route.method === (options.method ?? 'GET')) {
          const body = typeof options.body === 'string' ? JSON.parse(options.body) : {}
          const reply = await route.handle({ ids: match.slice(1).map(Number), params, body })
          // A copy, because the pages must not share objects with this backend.
          return reply === null ? new Response(null, { status: 204 }) : Response.json(reply)
        }
      }
      throw new Refusal(404, 'not_in_demo', 'This part of Episteme is not in the demo yet.')
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
      const { status, code, message } = error
      return Response.json({ detail: { code, message } }, { status })
    }
  }

  setTheScene()
  return answer

  /** Start with a workspace that somebody has used, because an empty one shows little. */
  function setTheScene() {
    const compared = samples.comparison.result.papers.map((paper) => paper.id)
    const project = nameCollection(null, {
      name: 'Air quality project',
      description: 'Sample list: forecasting particulate matter in five countries.',
    })
    for (const id of compared.toReversed()) {
      const mine = keep(id)
      mine.hasProfile = true
      mine.collectionIds = [project.id]
      mine.questions = samples.profiles[id].questions.slice(0, 1).map((one) => one.text)
    }
    for (const id of compared.slice(0, 3)) usageOf(id).listedAt = ++clock

    const [first, second, third] = compared
    const since = '2026-12-20T09:00:00Z'
    Object.assign(usageOf(first), {
      tags: ['deep learning', 'maps'],
      reading_status: 'reading',
      reading_since: since,
      notes: [
        {
          id: 1,
          text: 'Sample note: how does its grid of virtual stations compare with the LSTM papers?',
          written_at: since,
        },
      ],
      saved_method: samples.profiles[first].profile.answers.methodology,
    })
    Object.assign(usageOf(second), {
      tags: ['deep learning'],
      reading_status: 'to_read',
      reading_since: since,
    })
    Object.assign(usageOf(third), {
      tags: ['deep learning'],
      reading_status: 'finished',
      reading_since: since,
    })
  }
}

function search(params: URLSearchParams, show: (id: number) => Paper): SearchReply {
  const wanted = params.get('q')!.trim().toLowerCase().replace(/\s+/g, ' ')
  const isLink = /^https?:|^(doi:\s*)?10\.\d/.test(wanted)
  if (params.get('by') === 'meaning' && !isLink) {
    const message =
      'The demo can search by words only. Episteme itself also finds papers by their meaning.'
    throw new Refusal(409, 'not_in_demo', message)
  }
  const found = isLink ? findByLink(wanted) : findByWords(wanted)
  const yearFrom = Number(params.get('year_from') ?? 0)
  const yearTo = Number(params.get('year_to') ?? 9999)
  const author = params.get('author')?.trim().toLowerCase() ?? ''
  const field = params.get('field')
  const sources = params.getAll('source')
  const papers = isLink
    ? found
    : found.filter(
        (one) =>
          (one.year ?? 0) >= yearFrom &&
          (one.year ?? 0) <= yearTo &&
          one.authors.some((name) => name.toLowerCase().includes(author)) &&
          (!field || one.field_ids?.includes(Number(field))) &&
          (!sources.length || sources.some((source) => one.indexed_in?.includes(source))) &&
          (!params.has('has_pdf') || one.pdf_url !== null) &&
          // Every sample is a journal article.
          ['article', null].includes(params.get('kind')),
      )
  if (papers.length === 0 && isLink) {
    const message = 'This paper is not among the samples of the demo. Episteme itself can open it.'
    throw new Refusal(404, 'not_in_demo', message)
  }
  if (papers.length === 0) {
    const topics = Object.keys(samples.topics).map((one) => `“${one}”`)
    const message =
      `The demo knows only ${samples.papers.length} papers, and none of them fits. ` +
      `Try ${topics.join(', ')}. Episteme itself searches all of OpenAlex.`
    throw new Refusal(404, 'not_in_demo', message)
  }
  const sort = params.get('sort')
  if (sort === 'newest') papers.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
  if (sort === 'cited') papers.sort((a, b) => (b.cited_by_count ?? 0) - (a.cited_by_count ?? 0))
  return {
    found_by: isLink ? 'link' : 'words',
    in_abstracts: false,
    total: papers.length,
    has_more: false,
    papers: papers.map((one) => show(one.id)),
  }
}

function findByLink(link: string): SamplePaper[] {
  const clean = link.replace(/[/#?]+$/, '')
  const openalexId = clean.match(/openalex\.org\/(w\d+)$/)?.[1].toUpperCase()
  if (openalexId) return samples.papers.filter((one) => one.openalex_id === openalexId)
  return samples.papers.filter(
    (one) =>
      (one.doi && clean.endsWith(one.doi.toLowerCase())) ||
      [one.url, one.pdf_url].some((address) => address?.toLowerCase() === clean),
  )
}

function findByWords(text: string): SamplePaper[] {
  const topic = samples.topics[text]
  if (topic) return topic.map((id) => samples.papers.find((one) => one.id === id)!)
  const words = text.split(' ').filter((word) => !SMALL_WORDS.has(word))
  if (words.length === 0) return []
  const has = (place: string | null) =>
    words.every((word) => place?.toLowerCase().includes(word) ?? false)
  const inTitle = samples.papers.filter((one) => has(one.title))
  const elsewhere = samples.papers.filter(
    (one) => !has(one.title) && has(`${one.title} ${one.abstract} ${one.authors.join(' ')}`),
  )
  return [...inTitle, ...elsewhere]
}

/** Count again for some of the papers of the recorded comparison. */
function compareSome(ids: number[]): Comparison['result'] {
  const { papers, topics, model } = samples.comparison.result
  if (!ids.every((id) => papers.some((paper) => paper.id === id))) {
    const message =
      'The demo has a recorded comparison of the five air pollution papers in My papers only. ' +
      'Take the other papers off the list, then compare again.'
    throw new Refusal(409, 'not_in_demo', message)
  }
  const kept = Object.entries(topics).map(([topic, items]) => {
    const some = items
      .map((item) => ({ ...item, mentions: item.mentions.filter((m) => ids.includes(m.paper_id)) }))
      .filter((item) => item.mentions.length > 0)
      .toSorted((a, b) => b.mentions.length - a.mentions.length || a.name.localeCompare(b.name))
    return [topic, some]
  })
  return {
    papers: papers.filter((paper) => ids.includes(paper.id)),
    topics: Object.fromEntries(kept),
    model,
  }
}

type Format = keyof SamplePaper['citations']

function cite(ids: number[], format: Format) {
  const papers = samples.papers.filter((one) => ids.includes(one.id))
  const written = papers.map((one) => one.citations[format])
  if (format === 'apa') written.sort((a, b) => a.localeCompare(b))
  // The backend leaves the same space between citations.
  const text = format === 'ris' ? written.join('\r\n') : written.map((one) => one.trim()).join('\n\n')
  return { text, incomplete: [], problem: null }
}
