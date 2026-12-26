import { Quotes } from './AnswerText.tsx'
import type { Gap } from './api.ts'

// More quotes would push the next gap out of sight. The others open with a click.
const AT_FIRST = 2

type Props = { proof: Gap['proof']; withPdf?: Set<number> }

/** What each paper says, in its own words. Without the paper's PDF, a page number is not a link. */
export function Proof({ proof, withPdf }: Props) {
  const rest = proof.slice(AT_FIRST)
  return (
    <>
      <Papers proof={proof.slice(0, AT_FIRST)} withPdf={withPdf} />
      {rest.length > 0 && (
        <details className="more-proof">
          <summary>
            Quotes from {rest.length} more {rest.length === 1 ? 'paper' : 'papers'}
          </summary>
          <Papers proof={rest} withPdf={withPdf} />
        </details>
      )}
    </>
  )
}

function Papers({ proof, withPdf }: Props) {
  return (
    <ul className="proof">
      {proof.map((one) => (
        <li key={one.paper_id}>
          <Quotes quotes={one.quotes} pdfOf={withPdf?.has(one.paper_id) ? one.paper_id : null} />
          <a href={`#paper/${one.paper_id}`}>{one.title}</a>
        </li>
      ))}
    </ul>
  )
}
