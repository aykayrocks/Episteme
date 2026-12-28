import { Quotes } from './AnswerText.tsx'
import type { Gap } from './api.ts'

type Props = { proof: Gap['proof']; withPdf?: Set<number> }

/** What each paper says, in its own words. Without the paper's PDF, a page number is not a link. */
export function Proof({ proof, withPdf }: Props) {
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
