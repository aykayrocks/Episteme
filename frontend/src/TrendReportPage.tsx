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
  const first = result.years[0].year
  const last = result.years[result.years.length - 1].year
  return (
    <>
      <p>
        <a href="#trends">All reports</a>
      </p>
      <h2>Trends in “{report.words}”</h2>
      <p>
        OpenAlex has {result.total.toLocaleString('en')} papers from {first} to {last} with these
        words in the title or abstract{report.field && `, in ${nameField(report.field)}`}. Episteme
        read the abstracts of {papers.length.toLocaleString('en')} of them, the best matches from
        each period.
      </p>

      <Section title="How many papers">
        <YearChart years={result.years} />
        <Growth years={result.years} />
      </Section>

      <Section title="Where there may be a gap">
        <p className="facts">
          These are starting points, not proof. Episteme found them by counting words in the{' '}
          {papers.length} papers analysed, so some may make no sense for your topic. Before you
          choose one, open its papers and search for newer work.
        </p>
        {result.ideas.length === 0 && (
          <p>Nothing stood out here. Try a broader topic, or look at the open questions below.</p>
        )}
        {result.ideas.map((idea) => (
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
    </>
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
            count={idea.kind === 'combination' ? undefined : idea.counts[0]}
          />
        </details>
      )}
    </article>
  )
}

function describe({ kind, names, counts, in_openalex }: TrendIdea, result: Result) {
  const [one, two] = names
  const recent = result.periods[3].year_from
  if (kind === 'asked') {
    return {
      title: `Open questions about ${one}`,
      reason: `Among the papers analysed, ${counts[0]} since ${recent} say that something about it is unknown or needs more research.`,
    }
  }
  if (kind === 'combination') {
    const all =
      in_openalex === 0
        ? 'A search of all of OpenAlex found none for this topic and these years either.'
        : `In all of OpenAlex, ${in_openalex} ${in_openalex === 1 ? 'paper on this topic mentions' : 'papers on this topic mention'} both in these years.`
    return {
      title: `${one} together with ${two}`,
      reason: `Among the papers analysed, ${counts[0]} mention ${one} and ${counts[1]} mention ${two}, but none mentions both. ${all}`,
    }
  }
  if (kind === 'new_method') {
    return {
      title: `Rare and recent here: ${one}`,
      reason: `Only ${counts[0]} of the ${result.papers.length} papers analysed mention it, all since ${recent}.`,
    }
  }
  return {
    title: `Studies in ${one}`,
    reason: `Of the ${counts[1]} papers analysed that name a country, ${counts[0] === 0 ? 'none names' : counts[0] === 1 ? 'only 1 names' : `only ${counts[0]} name`} one in ${one}.`,
  }
}
