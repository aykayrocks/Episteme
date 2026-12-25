import { useEffect, useState } from 'react'
import { Quotes } from './AnswerText.tsx'
import { listComparisons, Problem, type Comparison, type SharedItem } from './api.ts'
import { FieldWarning } from './FieldWarning.tsx'
import { useLibrary } from './library.ts'

// The names on the left must match TOPICS in the backend's compare.py.
const TOPICS = {
  techniques: { title: 'Methods and algorithms', one: 'method' },
  datasets: { title: 'Datasets and what was studied', one: 'dataset' },
  metrics: { title: 'How results were measured', one: 'measure' },
  regions: { title: 'Regions', one: 'region' },
  assumptions: { title: 'Assumptions', one: 'assumption' },
}

type ComparedPaper = Comparison['result']['papers'][number]

/** One finished comparison: a chart for each topic, with the quotes behind every bar. */
export function ComparisonPage({ id }: { id: number }) {
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    listComparisons()
      .then((all) => {
        if (!isOpen) return
        const found = all.find((one) => one.id === id)
        if (found) setComparison(found)
        else setProblem('This comparison no longer exists.')
      })
      .catch((error: unknown) => {
        if (isOpen) setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
      })
    return () => {
      isOpen = false
    }
  }, [id])

  if (!comparison) return problem ? <p className="problem">{problem}</p> : <p>Loading…</p>

  const { papers, topics, model } = comparison.result
  return (
    <>
      <p>
        <a href="#compare">All comparisons</a>
      </p>
      <h2>What these {papers.length} papers share</h2>
      <p>
        Each bar shows how many of the {papers.length} papers have something. Click a bar to see
        which papers, and their own words.
      </p>
      <p className="facts">
        This is only about these {papers.length} papers, not about the whole field.{' '}
        {`${model} decided which words mean the same thing. Episteme looked up the words in each paper’s profile, and did the counting. `}
        The AI can still miss something, so a count can be too low.
        {model.includes('lite') &&
          ' This is Google’s simpler AI, because the better ones were busy or used up for today.'}
      </p>
      <FieldWarning papers={papers} />
      <details className="choices">
        <summary>The {papers.length} papers</summary>
        <ol>
          {papers.map((paper) => (
            <li key={paper.id}>
              <PaperTitle paper={paper} />
            </li>
          ))}
        </ol>
      </details>
      {Object.entries(TOPICS).map(([name, { title, one }]) => (
        <Topic key={name} title={title} one={one} items={topics[name]} papers={papers} />
      ))}
    </>
  )
}

type TopicProps = { title: string; one: string; items: SharedItem[]; papers: ComparedPaper[] }

function Topic({ title, one, items, papers }: TopicProps) {
  const shared = items.filter((item) => item.mentions.length > 1)
  const single = items.filter((item) => item.mentions.length === 1)
  return (
    <section className="topic">
      <h2>{title}</h2>
      {items.length === 0 && <p className="facts">Nothing found in these papers.</p>}
      {items.length > 0 && shared.length === 0 && (
        <p className="facts">No {one} was found in more than one of these papers.</p>
      )}
      {shared.map((item) => (
        <Row key={item.name} item={item} papers={papers} isBar />
      ))}
      {single.length > 0 && (
        <details className="singles">
          <summary>
            {one === 'method' ? 'Less explored here: ' : ''}
            {single.length} found in only one paper
          </summary>
          {one === 'method' && (
            <p className="facts">
              Only one of these {papers.length} papers uses each of these methods. Papers outside
              this comparison may use them often.
            </p>
          )}
          {single.map((item) => (
            <Row key={item.name} item={item} papers={papers} />
          ))}
        </details>
      )}
    </section>
  )
}

type RowProps = { item: SharedItem; papers: ComparedPaper[]; isBar?: boolean }

/** One row of the chart, or only a name if a bar would say nothing. It opens, so nobody has to trust a number without its proof. */
function Row({ item, papers, isBar }: RowProps) {
  const { papers: saved } = useLibrary()
  const number = item.mentions.length
  return (
    <details className={isBar ? 'bar' : 'name'}>
      <summary title={`${number} of ${papers.length} papers`}>
        <span className="bar-name">{item.name}</span>
        {isBar && (
          <span className="bar-line">
            <span className="bar-fill" style={{ width: `${(number / papers.length) * 100}%` }} />
            <span className="bar-count">
              {number}
              <span className="for-screen-readers"> of {papers.length} papers</span>
            </span>
          </span>
        )}
      </summary>
      <ul>
        {item.mentions.map((mention) => {
          const paper = papers.find((one) => one.id === mention.paper_id)
          // The user may have removed the PDF since.
          const file_name = saved?.find((one) => one.id === mention.paper_id)?.file_name ?? null
          return (
            <li key={mention.paper_id}>
              {paper && <PaperTitle paper={paper} />}
              <p>
                {mention.is_exact
                  ? `Its words: “${mention.words}”`
                  : `The AI’s summary of it says “${mention.words}”. The paper may use other words:`}
              </p>
              <Quotes quotes={mention.quotes} paper={{ id: mention.paper_id, file_name }} />
            </li>
          )
        })}
      </ul>
    </details>
  )
}

function PaperTitle({ paper }: { paper: ComparedPaper }) {
  return (
    <>
      <a href={`#paper/${paper.id}`}>{paper.title}</a>
      {paper.source === 'abstract' && <span className="facts"> (abstract only)</span>}
    </>
  )
}
