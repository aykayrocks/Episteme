import type { Answer, Paper, Quote } from './api.ts'

// The backend uses these names when a paper's own headings do not tell us more.
const UNKNOWN_SECTIONS = ['front', 'other']

type Props = { answer: Answer; paper: Paper }

/** One answer about a paper, with the paper's own sentences to prove it. */
export function AnswerText({ answer, paper }: Props) {
  if (answer.state === 'not_stated') return <p className="facts">Not stated.</p>
  if (answer.state === 'unconfirmed') {
    return (
      <p className="facts">
        Not confirmed. The AI gave an answer, but Episteme could not find its proof in the paper.
      </p>
    )
  }
  return (
    <>
      <p>{answer.text}</p>
      <details>
        <summary>
          {answer.quotes.length === 1 ? 'Quote' : 'Quotes'} from the paper ({answer.quotes.length})
        </summary>
        <Quotes quotes={answer.quotes} paper={paper} />
      </details>
    </>
  )
}

type QuotesProps = { quotes: Quote[]; paper: Pick<Paper, 'id' | 'file_name'> }

/** The paper's own sentences, each with a link to its page. */
export function Quotes({ quotes, paper }: QuotesProps) {
  return quotes.map((quote) => (
    <blockquote key={quote.text}>
      {quote.text}
      <footer>
        <QuotePlace page={quote.page} section={quote.section} paper={paper} />
      </footer>
    </blockquote>
  ))
}

type PlaceProps = { page: number | null; section: string; paper: QuotesProps['paper'] }

function QuotePlace({ page, section, paper }: PlaceProps) {
  if (page === null) return 'From the abstract'
  const name = `Page ${page} of the PDF`
  return (
    <>
      {paper.file_name ? (
        <a href={`/api/uploads/${paper.id}/pdf#page=${page}`} target="_blank" rel="noreferrer">
          {name}
        </a>
      ) : (
        name
      )}
      {!UNKNOWN_SECTIONS.includes(section) && `, ${section}`}
    </>
  )
}
