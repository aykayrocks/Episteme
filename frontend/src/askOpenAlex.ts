/** What OpenAlex said to one question. */
type Answer = { address: string; status: number; text: string }

const OPENALEX = 'https://api.openalex.org/works?'
const CONTENT_TYPE = 'application/x-episteme-answers'
const AT_ONCE = 3
const TRIES = 3
// A trend report needs 3 to 5 rounds. More would mean that something is wrong.
const MOST_ROUNDS = 10

/** Thrown if this browser cannot reach OpenAlex. */
export class NoOpenAlex extends Error {}

/** Seconds before asking again. The tests set it to 0. */
export const patience = { seconds: 2 }

/**
 * On the website, a reply can say that it first needs to know something from OpenAlex. Then this
 * browser asks there, because OpenAlex gives every internet connection its own free searches. After
 * that we send the same request again, with the answers. The backend's part is relay.py.
 */
export async function fetchWithOpenAlex(
  address: string,
  options?: RequestInit,
  // fetchSlowly for a request that can take minutes.
  send: (address: string, options?: RequestInit) => Promise<Response> = fetch,
): Promise<Response> {
  let reply = await send(address, options)
  const answers: Answer[] = []
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    const questions = await readQuestions(reply)
    if (!questions) return reply
    answers.push(...(await askAll(questions, options?.signal)))
    reply = await send(address, await pack(options, answers))
  }
  return reply
}

async function readQuestions(reply: Response): Promise<string[] | null> {
  if (reply.status !== 409) return null
  const body = (await reply.clone().json().catch(() => null)) as {
    detail?: { code?: string; questions?: string[] }
  } | null
  if (body?.detail?.code !== 'ask_openalex') return null
  // Our own website sends these, and they may lead nowhere else.
  const questions = (body.detail.questions ?? []).filter((one) => one.startsWith(OPENALEX))
  return questions.length > 0 ? questions : null
}

async function askAll(questions: string[], signal?: AbortSignal | null): Promise<Answer[]> {
  const answers: Answer[] = []
  const waiting = [...questions]
  const askNext = async () => {
    for (let one = waiting.shift(); one; one = waiting.shift()) answers.push(await ask(one, signal))
  }
  await Promise.all(Array.from({ length: AT_ONCE }, askNext))
  return answers
}

async function ask(address: string, signal?: AbortSignal | null): Promise<Answer> {
  for (let attempt = 1; ; attempt += 1) {
    let status: number
    let text: string
    try {
      // OpenAlex learns the question, and nothing about the page or the person.
      const reply = await fetch(address, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      status = reply.status
      text = await reply.text()
    } catch (error) {
      if (signal?.aborted) throw error
      throw new NoOpenAlex()
    }
    // OpenAlex allows only a few questions a second. A used-up day does not come back by waiting.
    // The backend has the same rule in openalex.py.
    const isUsedUp = /budget|credits/i.test(text) && !/temporarily/i.test(text)
    const canPass = status >= 500 || (status === 429 && !isUsedUp)
    if (!canPass || attempt === TRIES) return { address, status, text }
    await new Promise((done) => setTimeout(done, patience.seconds * 1000))
  }
}

/** Put a request and the answers into one envelope. */
async function pack(options: RequestInit | undefined, answers: Answer[]): Promise<RequestInit> {
  const text = JSON.stringify({
    method: options?.method ?? 'GET',
    body: typeof options?.body === 'string' ? options.body : null,
    answers,
  })
  const headers: Record<string, string> = { 'Content-Type': CONTENT_TYPE }
  let body: BodyInit = text
  // The website accepts at most 4.5 MB, and the answers for a trend report are larger.
  if (typeof CompressionStream !== 'undefined') {
    const packed = new Response(text).body!.pipeThrough(new CompressionStream('gzip'))
    body = await new Response(packed).arrayBuffer()
    headers['Content-Encoding'] = 'gzip'
  }
  return { method: 'POST', headers, body, signal: options?.signal }
}
