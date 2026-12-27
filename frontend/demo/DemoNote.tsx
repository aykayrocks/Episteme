import { useEffect, useState } from 'react'
import { loadTrends, samples, type Licence } from './samples.ts'

const EXAMPLE = samples.comparison.result.papers[0].id

const LICENCES: Record<Licence, string> = {
  'CC BY': 'https://creativecommons.org/licenses/by/4.0/',
  CC0: 'https://creativecommons.org/publicdomain/zero/1.0/',
}

const isStart = () => window.location.hash.length <= 1

/** Tells a visitor what this is and where to look first. On the other pages it is one line. */
export function DemoNote() {
  const [isLong, setIsLong] = useState(isStart)

  useEffect(() => {
    const look = () => setIsLong(isStart())
    window.addEventListener('hashchange', look)
    return () => window.removeEventListener('hashchange', look)
  }, [])

  if (!isLong) {
    return (
      <aside className="demo-note" aria-label="About this demo">
        <strong>Demo with recorded answers.</strong> Nothing you do here is sent to Google or
        anyone else. <a href="#">About this demo</a>
      </aside>
    )
  }
  return (
    <aside className="demo-note" aria-label="About this demo">
      <p>
        <strong>This is a demo of Episteme,</strong> a free app that helps students find,
        understand and compare research papers. The real one runs on your own computer. Here you can
        look around without installing anything.
      </p>
      <ol>
        <li>
          <a href={`#paper/${EXAMPLE}`}>Open a paper’s profile</a>: short answers, each with a quote
          that Episteme found in the paper.
        </li>
        <li>
          <a href={`#comparison/${samples.comparison.id}`}>See five papers compared</a>: click a sentence
          for the proof behind it.
        </li>
        <li>
          <a href="#trends/1">See how a topic changes over ten years</a>, and where a gap may be.
        </li>
        <li>
          <a href="#compare">Compare a few yourself</a>, or <a href="#question">search the samples</a>.
        </li>
      </ol>
      <details>
        <summary>What is real here?</summary>
        <p>
          The {samples.papers.length} papers are real. The profiles, answers and comparison were
          made by running Episteme on the papers’ full text, and recorded. The
          demo has no AI and no server behind it, so it cannot read new papers or answer new
          questions. Lists of cited papers show only
          those with a free licence, and the report on a topic shows sentences only from such papers. The collection, tags, reading list and note are examples. What you change stays
          in this tab, and reloading the page resets it.
        </p>
      </details>
    </aside>
  )
}

type Source = Awaited<ReturnType<typeof loadTrends>>['sources'][number]

/** The licences ask us to name the authors of everything we show. */
export function SampleList() {
  const [quoted, setQuoted] = useState<Source[]>([])

  return (
    <aside className="demo-samples" aria-label="Sample papers and licences">
      <details onToggle={() => void loadTrends().then(({ sources }) => setQuoted(sources))}>
        <summary>Sample papers and their licences</summary>
        <p>
          Every sample paper has a licence that lets anyone share it: CC BY, which asks to name the
          authors, or CC0. PubMed Central confirms the licence of each one. Abstracts and quotes are
          the authors’ own words. Descriptions of the papers come from OpenAlex.
        </p>
        <Sources papers={samples.papers} />
        <h2>Papers that only the report on a topic quotes</h2>
        <p>
          The report on a topic shows a sentence from these papers. OpenAlex lists them as CC BY, and their
          journals are in the Directory of Open Access Journals.
        </p>
        <Sources papers={quoted} />
      </details>
    </aside>
  )
}

function Sources({ papers }: { papers: Source[] }) {
  return (
    <ul>
      {papers.map((paper) => (
        <li key={paper.url ?? paper.title}>
          <a href={paper.url ?? undefined} target="_blank" rel="noreferrer">
            {paper.title}
          </a>
          . {paper.authors.join(', ')}. {paper.venue}, {paper.year}.{' '}
          <a href={LICENCES[paper.licence]} target="_blank" rel="noreferrer">
            {paper.licence}
          </a>
        </li>
      ))}
    </ul>
  )
}
