import { UNREADABLE, type Answer, type Paper, type Quote } from './api.ts'
import { ExplainedText, type Word } from './ExplainedText.tsx'

// The backend uses these names when a paper's own headings do not tell us more.
const UNKNOWN_SECTIONS = ['front', 'other']

type Props = {
  answer: Answer
  paper: Paper
  /** True if the AI read no more than the abstract. The paper itself may say more. */
  isAbstract?: boolean
  /** Difficult words. A click on one in the answer shows its meaning. */
  words?: Word[]
}

/** One answer about a paper, with the paper's own sentences to prove it. */
export function AnswerText({ answer, paper, isAbstract, words = [] }: Props) {
  if (answer.state === 'not_stated') {
    return <p className="facts">Not stated{isAbstract && ' in the abstract'}.</p>
  }
  if (answer.state === 'unconfirmed') {
    return (
      <p className="facts">
        Not confirmed. The AI gave an answer, but Episteme could not find its proof in the paper.
      </p>
    )
  }
  return (
    <>
      <ExplainedText text={answer.text} words={words} />
      <details>
        <summary>
          {answer.quotes.length === 1 ? 'Quote' : 'Quotes'} from the paper ({answer.quotes.length})
        </summary>
        <Quotes quotes={answer.quotes} pdfOf={paper.file_name ? paper.id : null} />
      </details>
    </>
  )
}

/** pdfOf is the ID of the paper, or null if Episteme does not have its PDF. */
type QuotesProps = { quotes: Quote[]; pdfOf: number | null }

/** The paper's own sentences, each with a link to its page. */
export function Quotes({ quotes, pdfOf }: QuotesProps) {
  return quotes.map((quote) => (
    <blockquote key={quote.text}>
      {quote.text}
      {quote.text.includes(UNREADABLE) && (
        <p className="facts">
          {UNREADABLE} is a symbol that Episteme could not read. Look it up in the paper before you
          use a number.
        </p>
      )}
      <footer>
        <QuotePlace page={quote.page} section={quote.section} pdfOf={pdfOf} />
      </footer>
    </blockquote>
  ))
}

type PlaceProps = { page: number | null; section: string; pdfOf: number | null }

function QuotePlace({ page, section, pdfOf }: PlaceProps) {
  if (page === null) {
    if (section === 'abstract') return 'From the abstract'
    return `From the full text${UNKNOWN_SECTIONS.includes(section) ? '' : `, ${section}`}`
  }
  const name = `Page ${page} of the PDF`
  return (
    <>
      {pdfOf ? (
        <a href={`/api/uploads/${pdfOf}/pdf#page=${page}`} target="_blank" rel="noreferrer">
          {name}
        </a>
      ) : (
        name
      )}
      {!UNKNOWN_SECTIONS.includes(section) && `, ${section}`}
    </>
  )
}
