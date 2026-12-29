import { useState } from 'react'
import { Quotes } from './AnswerText.tsx'
import { makerOf, type Comparison, type SharedItem } from './api.ts'
import { DownloadButton } from './DownloadButton.tsx'
import { FieldWarning } from './FieldWarning.tsx'
import { Overall } from './Overall.tsx'
import { useLibrary } from './library.ts'
import { areFromDifferentPlaces } from './sayInWords.ts'
import { SaveComparison } from './SaveComparison.tsx'
import { SideBySide } from './SideBySide.tsx'
import { TOPICS, type Topic as TopicName } from './topics.ts'
import { useComparison } from './useComparison.ts'
import { useProfiles } from './useProfiles.ts'

type ComparedPaper = Comparison['result']['papers'][number]

/** One finished comparison. Nothing here uses a Gemini request. */
export function ComparisonPage({ id }: { id: number }) {
  const { comparison, problem } = useComparison(id)
  const name = useLibrary().savedComparisons.find((one) => one.id === id)?.name
  if (!comparison) return problem ? <p className="problem">{problem}</p> : <p role="status">Loading…</p>
  return (
    <div className="comparison">
      <p>
        <a href="#compare">All comparisons</a>
      </p>
      {name && <h2 className="page-title handwritten">{name}</h2>}
      <FieldWarning papers={comparison.result.papers} />
      <Results id={id} result={comparison.result} />
      <p className="row next">
        <a className="button primary" href={`#gaps/${id}`}>
          Next: possible gaps
        </a>
        <a className="button" href="#question">
          Find more papers
        </a>
      </p>
    </div>
  )
}

/** The papers side by side, what that adds up to, and the counts for those who want them. */
function Results({ id, result }: { id: number; result: Comparison['result'] }) {
  const { profiles, problem } = useProfiles(result.papers.map((paper) => paper.id))
  const [hasCharts, setHasCharts] = useState(false)
  if (problem) {
    return (
      <p className="problem" role="alert">
        {problem}
      </p>
    )
  }
  if (!profiles) return <p role="status">Loading…</p>
  const { papers } = result
  return (
    <>
      <div className="comparison-do">
        <SaveComparison id={id} />
        <DownloadButton
          title={`Comparison of ${papers.length} papers`}
          describe={async () =>
            (await import('./download/comparisonFile.ts')).describeComparison(result, profiles)
          }
          writeExcel={async () => (await import('./download/excel.ts')).writeExcel(result, profiles)}
        />
      </div>
      <SideBySide
        papers={result.papers}
        profiles={profiles}
        hasOwnScores={areFromDifferentPlaces(result)}
      />
      <Overall result={result} profiles={profiles} />
      <button type="button" aria-expanded={hasCharts} onClick={() => setHasCharts(!hasCharts)}>
        {hasCharts ? 'Hide the charts' : 'Show the counts as charts'}
      </button>
      {hasCharts && <Shared result={result} />}
    </>
  )
}

/** A chart for each topic. Each bar opens, to show its papers and quotes. */
function Shared({ result: { papers, topics, model } }: { result: Comparison['result'] }) {
  return (
    <section className="counts">
      <h2 className="page-title">What these {papers.length} papers share</h2>
      <p>
        Each bar shows how many of the {papers.length} papers have something. Click a bar to see
        which papers, and their own words.
      </p>
      <p className="facts">
        This is only about these {papers.length} papers, not about the whole field.{' '}
        {`${makerOf(model)} AI (${model}) decided which words mean the same thing. Episteme looked up the words in each paper’s profile, and did the counting. `}
        The AI can still miss something, so a count can be too low.
        {model.includes('lite') &&
          ' This is Google’s simpler AI, because the better ones were busy or used up for today.'}
      </p>
      {(Object.keys(TOPICS) as TopicName[]).map((name) => (
        <Topic key={name} {...TOPICS[name]} items={topics[name]} papers={papers} />
      ))}
    </section>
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
            {one === 'method' && 'Less explored here: '}
            {single.length} {one}
            {single.length > 1 && 's'} found in only one paper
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
          return (
            <li key={mention.paper_id}>
              {paper && <PaperTitle paper={paper} />}
              <p>
                {mention.is_exact
                  ? `Its words: “${mention.words}”`
                  : `The AI’s summary of it says “${mention.words}”. The paper may use other words:`}
              </p>
              <Quotes quotes={mention.quotes} pdfOf={paper?.has_pdf ? paper.id : null} />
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
