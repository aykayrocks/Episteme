import { useState } from 'react'
import { Quotes } from './AnswerText.tsx'
import { Problem, takeQuickLook, type Paper, type Quote, type QuickLookReply } from './api.ts'

type Props = {
  paper: Paper
  /** Episteme may have downloaded the paper, so there is more to know about it now. */
  onRead: () => void
}

/** For a user without a key: the paper's own sentences that probably say its aim and future work. */
export function QuickLook({ paper, onRead }: Props) {
  const [reply, setReply] = useState<QuickLookReply | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState('')

  async function look() {
    setIsBusy(true)
    setProblem('')
    try {
      setReply(await takeQuickLook(paper.id))
      onRead()
    } catch (error) {
      setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
    }
    setIsBusy(false)
  }

  const isAbstract = reply?.source.kind === 'abstract'
  const pdfOf = paper.file_name ? paper.id : null
  return (
    <section className="panel" aria-labelledby="quick-look">
      <h2 id="quick-look">Quick look, without a key</h2>
      {!reply && (
        <>
          <p>
            Episteme looks for the paper’s own sentences about its aim and future work. It uses no AI,
            so you need no key, and the text of the paper goes to nobody.
          </p>
          {!isBusy && (
            <button type="button" onClick={() => void look()}>
              Take a quick look
            </button>
          )}
        </>
      )}
      <div role="status">
        {isBusy && <p>Looking through the paper. A free paper has to be downloaded first…</p>}
        {reply && (
          <p>
            <strong>This is a guess.</strong> Episteme only looks for typical wording, such as “this
            study aimed to”. In our test, about 1 in 4 of these sentences was wrong, so check them in
            the paper.
            {isAbstract && ' It could read only the abstract, which leaves a lot out.'}
          </p>
        )}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {reply && (
        <>
          <Guess title="Probably the aim" quotes={reply.aim} pdfOf={pdfOf} />
          <Guess title="Probably future work" quotes={reply.future_work} pdfOf={pdfOf} />
        </>
      )}
    </section>
  )
}

type GuessProps = { title: string; quotes: Quote[]; pdfOf: number | null }

function Guess({ title, quotes, pdfOf }: GuessProps) {
  return (
    <>
      <h3>{title}</h3>
      {quotes.length > 0 ? (
        <Quotes quotes={quotes} pdfOf={pdfOf} />
      ) : (
        <p className="facts">Nothing found. The paper may still say it in other words.</p>
      )}
    </>
  )
}
