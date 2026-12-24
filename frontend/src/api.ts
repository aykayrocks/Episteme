// The backend has the same limit in uploads.py.
const LARGEST_PDF = 50 * 1024 * 1024

/** One paper. It must match the PaperReply class in the backend's search.py. */
export type Paper = {
  id: number
  doi: string | null
  title: string
  authors: string[]
  year: number | null
  venue: string | null
  abstract: string | null
  url: string | null
  pdf_url: string | null
  cited_by_count: number | null
  is_retracted: boolean
  file_name: string | null
  is_saved: boolean
  collection_ids: number[]
}

export type Collection = {
  id: number
  name: string
  description: string | null
}

export type SearchReply = {
  found_by: 'words' | 'link'
  total: number
  has_more: boolean
  papers: Paper[]
}

export type UploadReply = {
  paper: Paper
  // False means that the backend could not tell which paper this is.
  recognised: boolean
  problem: string | null
}

export type PaperText = {
  title: string
  page_count: number
  pages: { number: number; before: string; paragraphs: string[] }[]
}

export type SearchForm = { words: string; author: string; yearFrom: string; yearTo: string }

/** A problem the backend explained in words that the user can read. */
export class Problem extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export function searchPapers(form: SearchForm, page: number): Promise<SearchReply> {
  const params = new URLSearchParams({ q: form.words, page: String(page) })
  if (form.author.trim()) params.set('author', form.author)
  if (form.yearFrom) params.set('year_from', form.yearFrom)
  if (form.yearTo) params.set('year_to', form.yearTo)
  return ask(`/api/search?${params}`)
}

export function uploadPdf(file: File): Promise<UploadReply> {
  if (file.size > LARGEST_PDF) {
    const message = 'This PDF is larger than 50 MB, which is the limit.'
    return Promise.reject(new Problem('too_large', message))
  }
  return ask(`/api/uploads?${new URLSearchParams({ name: file.name })}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  })
}

export const listSavedPapers = () => ask<Paper[]>('/api/papers')

export const savePaper = (id: number) => ask<Paper>(`/api/papers/${id}/saved`, { method: 'PUT' })

export const removePaper = (id: number) =>
  ask<Paper>(`/api/papers/${id}/saved`, { method: 'DELETE' })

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

export const readPdfText = (paperId: number) => ask<PaperText>(`/api/uploads/${paperId}/text`)

/** Say which paper a PDF is, with its title, a link or a DOI. */
export function correctPdf(paperId: number, text: string): Promise<UploadReply> {
  return ask(`/api/uploads/${paperId}/paper`, withJson('PUT', { text }))
}

export async function hasOpenAlexKey(): Promise<boolean> {
  return (await ask<{ saved: boolean }>('/api/openalex-key')).saved
}

export async function saveOpenAlexKey(key: string): Promise<void> {
  await ask('/api/openalex-key', withJson('PUT', { key }))
}

function withJson(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function ask<Reply>(address: string, options?: RequestInit): Promise<Reply> {
  let response: Response
  try {
    response = await fetch(address, options)
  } catch {
    throw new Problem('unreachable', 'Cannot reach the backend. Is it running?')
  }
  // 204 means that it worked and there is nothing to send back.
  if (response.status === 204) return null as Reply
  if (response.ok) return (await response.json()) as Reply

  const body = (await response.json().catch(() => null)) as {
    detail?: { code?: string; message?: string }
  } | null
  if (body?.detail?.code && body.detail.message) {
    throw new Problem(body.detail.code, body.detail.message)
  }
  if (response.status === 502) {
    throw new Problem('unreachable', 'Cannot reach the backend. Is it running?')
  }
  if (response.status === 422) {
    throw new Problem('invalid', 'Check what you typed. Years need four digits.')
  }
  throw new Problem('unknown', 'Something went wrong. The terminal shows the reason.')
}
