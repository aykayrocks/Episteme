import { useEffect, useState, type ReactNode } from 'react'
import { getTrendReport, Problem, type TrendIdea, type TrendReport } from './api.ts'
import { nameField } from './fields.ts'
import { CountBars, Growth, MethodGrid, PeriodRows, YearChart } from './TrendCharts.tsx'
import { EvidenceList } from './TrendEvidence.tsx'

type Result = TrendReport['result']

/** Everything that one report found, with the papers behind each number. */
export function TrendReportPage({ id }: { id: number }) {
  const [report, setReport] = useState<TrendReport | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    getTrendReport(id)
      .then((found) => isOpen && setReport(found))
      .catch((error: unknown) => {
        if (isOpen) setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
      })
    return () => {
      isOpen = false
    }
  }, [id])

  if (!report) return problem ? <p className="problem">{problem}</p> : <p role="status">Loading…</p>

  const { result } = report
  const { papers, periods } = result
  // Older reports have method pairs that Episteme would not suggest any more.
  const ideas = result.ideas.filter(
    ({ kind }) => result.ideas_dropped !== null || kind !== 'combination',
  )
  const first = result.years[0].year
  const last = result.years[result.years.length - 1].year
  return (
    <div className="report">
      <p>
        <a href="#trends">All reports</a>
      </p>
      <h2 className="page-title handwritten">Trends in “{report.words}”</h2>
      <p>
        OpenAlex has {result.total.toLocaleString('en')} papers from {first} to {last} with these
        words in the title or abstract{report.field && `, in ${nameField(report.field)}`}. Episteme
        read the abstracts of {papers.length.toLocaleString('en')} of them, the best matches from
        each period.
      </p>

      <Section title="Where there may be a gap">
        <p className="facts">
          These are starting points, not proof. Episteme found them by counting words, so some may
          make no sense for your topic. Before you choose one, open its papers and search for newer
          work.
        </p>
        <Checked result={result} words={report.words} />
        {ideas.map((idea) => (
          <Idea key={idea.kind + idea.names.join()} idea={idea} result={result} />
        ))}
      </Section>

      {result.questions.length > 0 && (
        <Section title="What authors say is still unknown">
          <p className="facts">
            Sentences from papers since {periods[3].year_from}. Some authors go on to answer the
            question in the same paper, so read on before you use one.
          </p>
          <details>
            <summary>Show {result.questions.length} sentences</summary>
            <EvidenceList evidence={result.questions} papers={papers} />
          </details>
        </Section>
      )}

      <Section title="How many papers">
        <YearChart years={result.years} />
        <Growth years={result.years} />
      </Section>

      <Section title="Themes over time">
        <HowToRead what="a theme" />
        <PeriodRows rows={result.themes} periods={periods} papers={papers} />
      </Section>

      <Section title="Methods and tools over time">
        {result.methods.length > 0 ? (
          <PeriodRows rows={result.methods} periods={periods} papers={papers} />
        ) : (
          <p className="facts">No method was found in three or more of these abstracts.</p>
        )}
        {result.rare_methods.length > 0 && (
          <details className="singles">
            <summary>Rarely mentioned here: {result.rare_methods.length} methods</summary>
            <p className="facts">
              Only one or two of the papers analysed mention each of these. Papers that Episteme did
              not read may use them often.
            </p>
            {result.rare_methods.map((row) => (
              <details key={row.name} className="name">
                <summary>
                  <span className="bar-name">{row.name}</span>
                </summary>
                <EvidenceList evidence={row.evidence} papers={papers} />
              </details>
            ))}
          </details>
        )}
      </Section>

      {result.grid.length > 0 && (
        <Section title="Methods mentioned together">
          <p className="facts">
            Each number is how many of the papers analysed mention both methods. Click one to see
            the papers.
          </p>
          <MethodGrid grid={result.grid} papers={papers} />
        </Section>
      )}

      <Section title="Datasets">
        {result.datasets.length > 0 ? (
          <PeriodRows rows={result.datasets} periods={periods} papers={papers} />
        ) : (
          <p className="facts">No dataset was named in two or more of these abstracts.</p>
        )}
        <p className="facts">
          Many papers name their data only in the full text, so these numbers are too low. Compare
          papers to look deeper.
        </p>
      </Section>

      <Section title="Places">
        <h3>Countries that the abstracts name</h3>
        <p className="facts">
          {result.papers_with_place} of the {papers.length} papers analysed name a country or one of
          its cities. This is often where the data comes from.
        </p>
        {result.places.length > 0 && (
          <PeriodRows rows={result.places} periods={periods} papers={papers} />
        )}
        <h3>Countries where the authors work</h3>
        <p className="facts">
          From all {result.total.toLocaleString('en')} papers. A paper with authors in two countries
          counts for both.
        </p>
        <CountBars rows={result.author_countries.map(([name, count]) => ({ name, count }))} />
      </Section>

      <Section title="How this works">
        <p className="facts">
          Episteme looked for names of methods, datasets, themes and countries in each title and
          abstract, and counted the papers that have them. No AI wrote any of this. A paper that
          mentions a method may not use it, and a method that is only in the full text is missed.
          Papers without an English abstract are not read. ▲ and ▼ mark a change between the first
          two and the last two periods that is too big to be likely by chance. Paper details come
          from <a href="https://openalex.org">OpenAlex</a>.
        </p>
      </Section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="topic">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

function HowToRead({ what }: { what: string }) {
  return (
    <p className="facts">
      Each number is the share of the papers analysed from those years that mention {what}. Darker
      means more. Click a line to see papers and their own words.
    </p>
  )
}

function Idea({ idea, result }: { idea: TrendIdea; result: Result }) {
  const { title, reason } = describe(idea, result)
  return (
    <article className="trend-idea">
      <h3>{title[0].toUpperCase() + title.slice(1)}</h3>
      <p>{reason}</p>
      {idea.evidence.length > 0 && (
        <details>
          <summary>The papers behind this</summary>
          <EvidenceList
            evidence={idea.evidence}
            papers={result.papers}
            count={idea.kind === 'combination' ? idea.counts[1] : idea.counts[0]}
          />
        </details>
      )}
    </article>
  )
}

/** What happened when Episteme looked for each idea in all of OpenAlex. */
function Checked({ result, words }: { result: Result; words: string }) {
  const { ideas, ideas_dropped: dropped, ideas_unchecked: unchecked } = result
  if (dropped === null) {
    return (
      <p>
        This report is from before Episteme checked its ideas in all of OpenAlex. To check them,{' '}
        <a href="#trends">explore “{words}” again</a>.
      </p>
    )
  }
  const all = ideas.length + dropped
  return (
    <>
      {all > 0 && (
        <p>
          Episteme looked for {all === 1 ? 'one idea' : `${all} ideas`} in all{' '}
          {number(result.total)} papers on this topic.{' '}
          {dropped === 0 ? 'All of them held up.' : `It left out ${dropped} that did not hold up.`}
        </p>
      )}
      {unchecked > 0 && (
        <p>
          {unchecked === 1 ? 'One more idea' : `${unchecked} more ideas`} could not be checked, so{' '}
          {unchecked === 1 ? 'it is' : 'they are'} not shown. Explore the topic again tomorrow.
        </p>
      )}
      {ideas.length === 0 && (
        <p>
          Nothing is left to suggest. Try a broader topic, or look at what authors say is still
          unknown.
        </p>
      )}
    </>
  )
}

const number = (value: number) => value.toLocaleString('en')

function describe(idea: TrendIdea, result: Result) {
  const { kind, names, counts, similar, in_openalex: found, expected, earlier } = idea
  const [one, two] = names
  const recent = result.periods[3].year_from
  // Only reports from before the check have no number here.
  const inAll = (what: string) =>
    found === null
      ? ''
      : ` In all of OpenAlex, ${number(found)} of the ${number(result.total)} papers on this topic ${what}`
  if (kind === 'asked') {
    return {
      title: `Open questions about ${one}`,
      reason: `Among the papers analysed, ${counts[0]} since ${recent} say that something about it is unknown or needs more research.${inAll('mention it.')}`,
    }
  }
  if (kind === 'combination') {
    return {
      title: `${one} together with ${two}`,
      reason: `Papers on this topic rarely mention both.${inAll(`do. If the two had nothing to do with each other, it would be about ${number(expected ?? 0)}.`)} It may still be worth a look: among the papers analysed, ${counts[1]} mention ${two} with methods that often appear beside ${one}, such as ${similar.join(', ')}.`,
    }
  }
  if (kind === 'new_method') {
    const before = earlier === 0 ? 'none' : `only ${number(earlier ?? 0)}`
    return {
      title: `Rare and recent here: ${one}`,
      reason: `Only ${counts[0]} of the ${result.papers.length} papers analysed mention it, all since ${recent}.${inAll(`mention it, ${before} of them from before ${recent}.`)}`,
    }
  }
  return {
    title: `Studies in ${one}`,
    reason: `Of the ${counts[1]} papers analysed that name a country, ${counts[0] === 0 ? 'none names' : counts[0] === 1 ? 'only 1 names' : `only ${counts[0]} name`} one in ${one}.${inAll('name one.')}`,
  }
}
