import { useEffect, useState, type CSSProperties } from 'react'
import { AnswerText } from './AnswerText.tsx'
import { getProfile, Problem, type Comparison, type ProfileReply } from './api.ts'
import { PART_TITLES } from './profileParts.ts'

type ComparedPaper = Comparison['result']['papers'][number]

// A table with one paper has nothing to compare.
const FEWEST = 2

/**
 * A table with a column for each paper and a row for each part of a profile.
 *
 * It reads the profiles that Episteme already has, so it uses no Gemini requests.
 */
export function SideBySide({ papers }: { papers: ComparedPaper[] }) {
  // Without a profile, the paper was removed after the comparison.
  const [replies, setReplies] = useState<Map<number, ProfileReply | null> | null>(null)
  const [problem, setProblem] = useState('')
  const [hidden, setHidden] = useState<number[]>([])

  useEffect(() => {
    let isOpen = true
    Promise.all(papers.map(async ({ id }) => [id, await findProfile(id)] as const))
      .then((found) => isOpen && setReplies(new Map(found)))
      .catch((error: unknown) => {
        if (isOpen) setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
      })
    return () => {
      isOpen = false
    }
  }, [papers])

  const shown = papers.filter((paper) => !hidden.includes(paper.id))

  function toggle(id: number) {
    setHidden(hidden.includes(id) ? hidden.filter((one) => one !== id) : [...hidden, id])
  }

  return (
    <section aria-labelledby="side-by-side">
      <h2 className="page-title" id="side-by-side">Side by side</h2>
      <p>
        Read across a row to see how the papers differ. An AI wrote the answers, and it can
        misunderstand a paper. Open the quotes under an answer to check it in the paper’s own words.
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {!replies && !problem && <p role="status">Loading…</p>}
      {replies && papers.length > FEWEST && (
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
      {replies && <Table papers={shown} replies={replies} />}
    </section>
  )
}

async function findProfile(id: number): Promise<ProfileReply | null> {
  try {
    const reply = await getProfile(id)
    return reply.profile ? reply : null
  } catch (error) {
    if (error instanceof Problem && error.code === 'not_found') return null
    throw error
  }
}

type TableProps = { papers: ComparedPaper[]; replies: Map<number, ProfileReply | null> }

function Table({ papers, replies }: TableProps) {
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
              const reply = replies.get(id)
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
          {Object.entries(PART_TITLES).map(([part, title]) => (
            <tr key={part}>
              <th scope="row">{title}</th>
              {papers.map(({ id }) => {
                const reply = replies.get(id)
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
