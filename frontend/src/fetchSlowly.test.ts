import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadAccount } from './account.ts'
import { comparePapers, listComparisonList } from './api.ts'
import { waiting } from './fetchSlowly.ts'

const ACCOUNT = { is_online: true, is_signed_in: true, name: 'Ann', email: '', has_drive: false, contact: '', tries_left: 0 }
const normal = { ...waiting }

const state = (name: string, body: unknown = null, status = 200) =>
  Response.json(body, { status, headers: { 'Episteme-Reply': name } })
const lost = () => Promise.reject(new TypeError('Failed to fetch'))

// How the request itself ends, and what each look at the ticket brings. The last look repeats.
let direct: (options?: RequestInit) => Promise<Response>
let looks: (() => Response | Promise<Response>)[]
let tickets: (string | null)[]
let looked: string[]

beforeEach(async () => {
  Object.assign(waiting, { between: 0.001 })
  direct = lost
  looks = []
  tickets = []
  looked = []
  vi.stubGlobal('fetch', async (address: string, options?: RequestInit) => {
    if (address === '/api/account') return Response.json(ACCOUNT)
    if (address.startsWith('/api/replies/')) {
      looked.push(address)
      return (looks.length > 1 ? looks.shift()! : looks[0])()
    }
    tickets.push(new Headers(options?.headers).get('Episteme-Ticket'))
    return direct(options)
  })
  await loadAccount()
})

afterEach(() => {
  Object.assign(waiting, normal)
  vi.unstubAllGlobals()
})

test('picks up the reply when the connection breaks', async () => {
  looks = [() => state('waiting', null, 202), lost, () => state('done', { id: 4 }, 201)]
  await expect(comparePapers([1, 2])).resolves.toEqual({ id: 4 })
  expect(tickets).toHaveLength(1)
  expect(new Set(looked)).toEqual(new Set([`/api/replies/${tickets[0]}`]))
})

test('picks up the reply when the connection is frozen, and lets go of it', async () => {
  let signal: AbortSignal | null | undefined
  direct = (options) => {
    signal = options?.signal
    return new Promise(() => undefined)
  }
  looks = [() => state('done', { id: 4 })]
  await expect(comparePapers([1, 2])).resolves.toEqual({ id: 4 })
  expect(signal?.aborted).toBe(true)
})

test('shows a problem that it picked up', async () => {
  looks = [() => state('done', { detail: { code: 'source_problem', message: 'Gemini is busy.' } }, 502)]
  await expect(comparePapers([1, 2])).rejects.toThrow('Gemini is busy.')
})

test('uses the direct reply if that comes first, and stops looking', async () => {
  direct = () => Promise.resolve(Response.json({ id: 5 }))
  looks = [() => state('waiting', null, 202)]
  await expect(comparePapers([1, 2])).resolves.toEqual({ id: 5 })
  await new Promise((done) => setTimeout(done, 20))
  expect(looked).toEqual([])
})

test.each([
  ['the internet is gone', lost],
  ['the request never arrived', () => state('unknown', null, 404)],
])('gives up when %s', async (_, look) => {
  looks = [look]
  await expect(comparePapers([1, 2])).rejects.toThrow('lost the connection')
  expect(looked).toHaveLength(3)
})

test('does not wait for ever', async () => {
  waiting.atMost = 0.01
  looks = [() => state('waiting', null, 202)]
  await expect(comparePapers([1, 2])).rejects.toThrow('took too long')
})

test('puts no ticket on a quick request', async () => {
  direct = () => Promise.resolve(Response.json([]))
  await listComparisonList()
  expect(tickets).toEqual([null])
})

test('goes on looking when the browser has sent the request twice', async () => {
  direct = () => Promise.resolve(new Response(null, { status: 202, headers: { 'Episteme-Reply': 'waiting' } }))
  looks = [() => state('waiting', null, 202), () => state('done', { id: 4 }, 201)]
  await expect(comparePapers([1, 2])).resolves.toEqual({ id: 4 })
})
