import { useState } from 'react'
import { findPaper, Problem, type Paper, type TrendEvidence, type TrendPaper } from './api.ts'
import { PaperCard } from './PaperCard.tsx'
import { useKeepFocus } from './useKeepFocus.ts'

type Props = { evidence: TrendEvidence[]; papers: TrendPaper[]; count?: number }

/** The papers behind a number, each with its own words. `count` is how many there are in total. */
export function EvidenceList({ evidence, papers, count = evidence.length }: Props) {
  return (
    <div className="trend-evidence">
      {count > evidence.length && (
        <p className="facts">
          {evidence.length} of these {count} papers:
        </p>
      )}
      <ul>
        {evidence.map((one) => (
          <EvidencePaper key={one.paper} paper={papers[one.paper]} quotes={one.quotes} />
        ))}
      </ul>
    </div>
  )
}

function EvidencePaper({ paper, quotes }: { paper: TrendPaper; quotes: string[] }) {
  const [full, setFull] = useState<Paper | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  useKeepFocus(isBusy)
  const [problem, setProblem] = useState('')

  /** The report has only the title, so we get the rest when the user wants to use the paper. */
  async function open() {
    setIsBusy(true)
    setProblem('')
    try {
      setFull(await findPaper(paper.openalex_id))
    } catch (error) {
      setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
    }
    setIsBusy(false)
  }

  return (
    <li>
      {full ? (
        <PaperCard paper={full} />
      ) : (
        <>
          {paper.title} <span className="facts">({paper.year})</span>
        </>
      )}
      {quotes
        // A title is no news below the same title.
        .filter((quote) => quote !== paper.title)
        .map((quote) => (
          <blockquote key={quote}>{quote}</blockquote>
        ))}
      {!full && (
        <button type="button" className="link" disabled={isBusy} onClick={() => void open()}>
          {isBusy ? 'Opening…' : 'Read, save or compare'}
          <span className="for-screen-readers">: {paper.title}</span>
        </button>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </li>
  )
}
