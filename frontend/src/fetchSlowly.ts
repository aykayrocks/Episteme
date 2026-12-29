import { readAccount } from './account.ts'

/** Thrown if the website is still not done after the longest time that it may take. */
export class TooSlow extends Error {}

/** Seconds. The tests make them shorter. */
export const waiting = {
  between: 5,
  // For one look. On a frozen connection it would otherwise wait for a very long time.
  forOneLook: 15,
  // The website stops working on a request after 300 seconds. See vercel.json.
  atMost: 320,
}
// After this many looks in a row without a useful answer, we believe that the connection is gone.
const MOST_MISSES = 3

/**
 * Send a request that can take minutes, because Google's AI does the work.
 *
 * On the website, a connection on which nothing happens for so long often breaks, although the
 * website goes on working and saves the result. So we put a ticket on the request, and look every
 * few seconds whether the reply is ready. Whichever way brings the reply first is fine. The
 * backend's part is slow_replies.py.
 */
export async function fetchSlowly(address: string, options: RequestInit = {}): Promise<Response> {
  if (!readAccount().is_online) return fetch(address, options)

  const ticket = crypto.randomUUID()
  const headers = new Headers(options.headers)
  headers.set('Episteme-Ticket', ticket)
  const connection = new AbortController()
  let isOver = false
  let isLost = false

  const direct = fetch(address, { ...options, headers, signal: connection.signal })
    .catch(() => null)
    .then((reply) => {
      // "waiting" means that the browser sent the request twice, because the connection broke. The
      // website is still working on the first one.
      if (reply && reply.headers.get('Episteme-Reply') !== 'waiting') return reply
      isLost = true
      // Only the other way can bring the reply now.
      return new Promise<never>(() => undefined)
    })

  async function look(): Promise<Response> {
    const end = Date.now() + waiting.atMost * 1000
    let misses = 0
    while (!isOver) {
      await new Promise((done) => setTimeout(done, waiting.between * 1000))
      if (isOver) break
      if (Date.now() > end) throw new TooSlow()
      const reply = await fetch(`/api/replies/${ticket}`, {
        signal: AbortSignal.timeout(waiting.forOneLook * 1000),
      }).catch(() => null)
      const state = reply?.headers.get('Episteme-Reply')
      if (reply && state === 'done') {
        connection.abort()
        return reply
      }
      misses = state === 'waiting' ? 0 : misses + 1
      if (isLost && misses >= MOST_MISSES) throw new TypeError('The connection is gone.')
    }
    return direct
  }

  try {
    return await Promise.race([direct, look()])
  } finally {
    isOver = true
  }
}
