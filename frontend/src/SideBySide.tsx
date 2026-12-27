import { useState, type CSSProperties } from 'react'
import { AnswerText } from './AnswerText.tsx'
import type { Comparison } from './api.ts'
import type { PART_TITLES } from './profileParts.ts'
import type { Profiles } from './useProfiles.ts'

type ComparedPaper = Comparison['result']['papers'][number]

// A table with one paper has nothing to compare.
const FEWEST = 2

/** The rows in the order in which they help most. The names on the left are those of PART_TITLES. */
const ROWS = {
  findings: 'What they found',
  research_question: 'What they wanted to know',
  methodology: 'How they did it',
  dataset: 'Data',
  objective: 'What they aimed for',
  techniques: 'Methods and tools',
  evaluation: 'How they judged their results',
  limitations: 'What their study is missing',
  future_work: 'What to study next',
  region: 'Where the data comes from',
  assumptions: 'What they assumed',
} satisfies Record<keyof typeof PART_TITLES, string>
const AT_FIRST = 4

type Props = { papers: ComparedPaper[]; profiles: Profiles; hasOwnScores: boolean }

/** A table with a column for each paper and a row for each part of a profile. */
export function SideBySide({ papers, profiles, hasOwnScores }: Props) {
  const [hidden, setHidden] = useState<number[]>([])
  const [isWhole, setIsWhole] = useState(false)

  const shown = papers.filter((paper) => !hidden.includes(paper.id))

  function toggle(id: number) {
    setHidden(hidden.includes(id) ? hidden.filter((one) => one !== id) : [...hidden, id])
  }

  return (
    <section aria-labelledby="side-by-side">
      <h2 className="page-title" id="side-by-side">
        Side by side
      </h2>
      <p>
        Read across a row to see how the papers differ. An AI wrote the answers, and it can
        misunderstand a paper, so check the quotes.
        {hasOwnScores &&
          ' Each paper tested on its own data, so a higher score does not mean a better method.'}
      </p>
      {papers.length > FEWEST && (
        <details className="choices">
          <summary>
            Choose papers to show ({shown.length} of {papers.length})
          </summary>
          {papers.map((paper) => {
            const isShown = shown.includes(paper)
            return (
              <label key={paper.id}>
                <input
                  type="checkbox"
                  checked={isShown}
                  disabled={isShown && shown.length <= FEWEST}
                  onChange={() => toggle(paper.id)}
                />
                {paper.title}
              </label>
            )
          })}
          <p className="facts">At least two papers stay in the table.</p>
        </details>
      )}
      <Table papers={shown} profiles={profiles} isWhole={isWhole} />
      <button
        type="button"
        className="all-rows"
        aria-expanded={isWhole}
        onClick={() => setIsWhole(!isWhole)}
      >
        {isWhole ? 'Show fewer rows' : `Show all ${Object.keys(ROWS).length} rows`}
      </button>
    </section>
  )
}

type TableProps = { papers: ComparedPaper[]; profiles: Profiles; isWhole: boolean }

function Table({ papers, profiles, isWhole }: TableProps) {
  const rows = Object.entries(ROWS).slice(0, isWhole ? undefined : AT_FIRST)
  return (
    // It scrolls by itself, so the titles stay in view. The tabIndex lets the arrow keys scroll it.
    <div
      className="side-by-side"
      role="region"
      aria-label="Papers side by side"
      tabIndex={0}
      style={{ '--papers': papers.length } as CSSProperties}
    >
      <table>
        <thead>
          <tr>
            <td />
            {papers.map(({ id, title }) => {
              const reply = profiles.get(id)
              return (
                <th key={id} scope="col">
                  <a href={`#paper/${id}`} title={title}>
                    {title}
                  </a>
                  <span className="facts">
                    {reply?.paper.year}
                    {reply?.profile?.source.kind === 'abstract' && ' (abstract only)'}
                    {!reply && 'No profile any more. Open the paper to make it again.'}
                  </span>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map(([part, title]) => (
            <tr key={part}>
              <th scope="row">{title}</th>
              {papers.map(({ id }) => {
                const reply = profiles.get(id)
                return (
                  <td key={id}>
                    {reply?.profile ? (
                      <AnswerText
                        answer={reply.profile.answers[part]}
                        paper={reply.paper}
                        isAbstract={reply.profile.source.kind === 'abstract'}
                      />
                    ) : (
                      <p className="facts">No profile</p>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
