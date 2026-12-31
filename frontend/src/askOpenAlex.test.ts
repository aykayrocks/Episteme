import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { acceptTryRules, searchPapers } from './api.ts'
import { patience } from './askOpenAlex.ts'
import { EMPTY_FORM } from './searchForm.ts'

const ONE = 'https://api.openalex.org/works?search=sleep'
const TWO = 'https://api.openalex.org/works?filter=openalex:W1'

type Envelope = { method: string; body: string | null; answers: { address: string; status: number; text: string }[] }

// What our own website still wants to know, round after round.
let rounds: string[][]
let envelopes: Envelope[]
let asked: string[]
let openAlex: (address: string) => Response

beforeEach(() => {
  patience.seconds = 0
  rounds = [[ONE], [TWO]]
  envelopes = []
  asked = []
  openAlex = (address) => Response.json({ about: address })
  vi.stubGlobal('fetch', async (address: string, options?: RequestInit) => {
    if (!address.startsWith('/')) {
      asked.push(address)
      expect(options).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' })
      return openAlex(address)
    }
    const headers = new Headers(options?.headers)
    if (headers.get('Content-Type') === 'application/x-episteme-answers') {
      expect(options?.method).toBe('POST')
      const bytes = new Uint8Array(await new Response(options?.body).arrayBuffer())
      const isPacked = headers.get('Content-Encoding') === 'gzip'
      envelopes.push(JSON.parse(isPacked ? gunzipSync(bytes).toString() : new TextDecoder().decode(bytes)))
    }
    const questions = rounds.shift()
    if (!questions) return Response.json({ papers: [] })
    const detail = { code: 'ask_openalex', message: 'Ask OpenAlex first.', questions }
    return Response.json({ detail }, { status: 409 })
  })
})

afterEach(() => {
  patience.seconds = 2
  vi.unstubAllGlobals()
})

const find = () => searchPapers(EMPTY_FORM, 1)

test('asks OpenAlex from this browser, and sends all answers back each time', async () => {
  await expect(find()).resolves.toEqual({ papers: [] })

  expect(asked).toEqual([ONE, TWO])
  expect(envelopes.map(({ answers }) => answers.map((one) => one.address))).toEqual([[ONE], [ONE, TWO]])
  expect(envelopes[1]).toMatchObject({ method: 'GET', body: null })
  expect(envelopes[1].answers[1]).toEqual({ address: TWO, status: 200, text: JSON.stringify({ about: TWO }) })
})

test('keeps the method and the body of the first request', async () => {
  await acceptTryRules()
  expect(envelopes[1]).toMatchObject({ method: 'PUT', body: '{"is_adult":true}' })
})

test('waits when OpenAlex is busy, but not when the free searches of the day are used up', async () => {
  rounds = [[ONE]]
  let isBusy = true
  openAlex = () => {
    const reply = isBusy ? new Response('Too fast', { status: 429 }) : new Response('{}')
    isBusy = false
    return reply
  }
  await find()
  expect(asked).toEqual([ONE, ONE])

  rounds = [[ONE]]
  asked = []
  openAlex = () => new Response('{"error":"daily_budget"}', { status: 429 })
  await find()
  expect(asked).toEqual([ONE])
  expect(envelopes.at(-1)?.answers[0].status).toBe(429)
})

test('says so when the browser cannot reach OpenAlex', async () => {
  openAlex = () => {
    throw new TypeError('Failed to fetch')
  }
  await expect(find()).rejects.toThrow('Your browser could not reach OpenAlex')
})

test('asks nobody but OpenAlex, and does not go on forever', async () => {
  rounds = [['https://example.com/works?']]
  await expect(find()).rejects.toThrow('Ask OpenAlex first.')
  expect(asked).toEqual([])

  rounds = Array.from({ length: 50 }, () => [ONE])
  await expect(find()).rejects.toThrow('Ask OpenAlex first.')
  expect(asked.length).toBeLessThan(20)
})
