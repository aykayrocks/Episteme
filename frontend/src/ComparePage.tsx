import { useEffect, useRef, useState } from 'react'
import {
  comparePapers,
  deleteComparison,
  findMissingFields,
  getProfile,
  listComparisons,
  listReferences,
  listSavedPapers,
  makeProfile,
  Problem,
  type Comparison,
  type Paper,
} from './api.ts'
import { FieldWarning } from './FieldWarning.tsx'
import { nameField } from './fields.ts'
import { KeyForm } from './KeyForm.tsx'
import { useLibrary } from './library.ts'

// The backend has the same limit in compare.py.
const MOST_PAPERS = 15

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

const isReadable = (paper: Paper) =>
  paper.has_profile || paper.file_name !== null || paper.abstract !== null

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`

/** Pick papers to compare: from My papers, or a paper together with the papers it cites. */
export function ComparePage({ paperId }: { paperId: number | null }) {
  const { papers: saved, reload, withLatest } = useLibrary()
  const [cited, setCited] = useState<Paper[] | null>(null)
  const [chosen, setChosen] = useState<number[]>(paperId === null ? [] : [paperId])
  const [progress, setProgress] = useState('')
  const [problem, setProblem] = useState('')
  const [needsKey, setNeedsKey] = useState(false)
  // Comparing takes minutes. If the user leaves in the meantime, we stop after the current paper.
  const isOpen = useRef(true)

  useEffect(() => {
    isOpen.current = true
    if (paperId !== null) {
      Promise.all([getProfile(paperId), listReferences(paperId)])
        .then(([{ paper }, references]) => {
          if (isOpen.current) setCited([paper, ...references.filter((one) => one.id !== paperId)])
        })
        .catch((error: unknown) => isOpen.current && setProblem(explain(error)))
    }
    return () => {
      isOpen.current = false
    }
  }, [paperId])

  // Papers saved with an older version of Episteme have no field yet. Without an answer the page
  // still works. It then says "Field unknown".
  const lacksFields =
    saved?.some((paper) => paper.field_ids === null && paper.cited_by_count !== null) ?? false
  useEffect(() => {
    if (lacksFields) findMissingFields().then(reload, () => undefined)
  }, [lacksFields, reload])

  const papers = (paperId === null ? saved : cited)?.map(withLatest)
  if (!papers) return problem ? <p className="problem">{problem}</p> : <p>Loading…</p>

  const picked = papers.filter((paper) => chosen.includes(paper.id) && isReadable(paper))

  async function run() {
    setProblem('')
    setNeedsKey(false)
    setProgress('Looking which papers have a profile…')
    let current = ''
    try {
      // Ask again, so that we never pay twice for a profile that was made in another window.
      const latest = await listSavedPapers()
      const ready = new Set(latest.filter((one) => one.has_profile).map((one) => one.id))
      const missing = picked.filter((paper) => !ready.has(paper.id))
      for (const [index, paper] of missing.entries()) {
        current = paper.title
        setProgress(`Reading paper ${index + 1} of ${missing.length}: ${paper.title}`)
        await makeProfile(paper.id)
        await reload()
        if (!isOpen.current) return
      }
      current = ''
      setProgress('Comparing the profiles. This can take three minutes…')
      const comparison = await comparePapers(picked.map((paper) => paper.id))
      if (isOpen.current) window.location.assign(`#comparison/${comparison.id}`)
    } catch (error) {
      const code = error instanceof Problem ? error.code : ''
      if (code === 'key_missing' || code === 'key_refused') setNeedsKey(true)
      // A missing key is not a mistake of the user. The form explains enough.
      if (code !== 'key_missing') {
        setProblem(current ? `${explain(error)} It stopped at “${current}”.` : explain(error))
      }
    }
    setProgress('')
  }

  function toggle(id: number) {
    setChosen(chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id])
  }

  return (
    <>
      <h2>{paperId === null ? 'Compare papers' : 'Compare a paper with the papers it cites'}</h2>
      <p>
        See which methods, datasets, measures, regions and assumptions the papers share. Pick 2 to{' '}
        {MOST_PAPERS} papers.
      </p>
      {paperId === null ? (
        <p className="facts">
          These are your saved papers. To compare a paper with the papers it cites, open its profile
          first.
        </p>
      ) : (
        <p className="facts">
          The papers it cites come from OpenAlex, the most cited ones first, and the list can miss
          some. The first ones are often about general methods, so look further down for papers on
          the same topic. <a href="#compare">Pick from My papers instead</a>
        </p>
      )}

      {papers.length < 2 ? (
        <p>
          {paperId === null
            ? 'Save at least two papers first. You can do that under Find papers.'
            : 'OpenAlex does not know which papers this one cites.'}
        </p>
      ) : (
        <fieldset disabled={progress !== ''}>
          <legend>
            {picked.length} of at most {MOST_PAPERS} papers picked
          </legend>
          <ul className="picks">
            {papers.map((paper) => (
              <li key={paper.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.includes(paper)}
                    disabled={
                      !isReadable(paper) ||
                      (picked.length >= MOST_PAPERS && !picked.includes(paper))
                    }
                    onChange={() => toggle(paper.id)}
                  />
                  <span>
                    {paper.title}
                    <span className="facts">{describe(paper, paper.id === paperId)}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}

      <FieldWarning papers={picked} />
      {picked.length > 0 && !progress && !needsKey && (
        <Costs papers={picked} onStart={() => void run()} />
      )}
      {progress && (
        <div role="status" className="panel">
          <p>{progress}</p>
          <p className="facts">
            Keep this page open. If you leave, it stops after the paper it is reading, and finished
            profiles are kept.
          </p>
        </div>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
          {picked.some((paper) => paper.has_profile) &&
            ' Finished profiles are kept, so you can go on later without using requests on them again.'}
        </p>
      )}
      {needsKey && <KeyForm service="gemini" onSaved={() => void run()} />}
      <EarlierComparisons />
    </>
  )
}

function describe(paper: Paper, isMain: boolean): string {
  const field = paper.field_ids?.[0]
  const facts = [
    isMain ? 'The paper you came from' : '',
    paper.year,
    field === undefined ? 'Field unknown' : nameField(field),
  ]
  if (!isReadable(paper)) facts.push('Cannot be read: no abstract, and you have not added its PDF')
  else if (paper.has_profile) facts.push('Has a profile')
  else facts.push(paper.file_name ? 'Your PDF' : 'Abstract only')
  if (paper.is_retracted) facts.push('Retracted: do not rely on it')
  return facts.filter(Boolean).join(' · ')
}

/** Says what a comparison takes from the free allowance, and what goes to Google. */
function Costs({ papers, onStart }: { papers: Paper[]; onStart: () => void }) {
  const missing = papers.filter((paper) => !paper.has_profile)
  const hasPdf = missing.some((paper) => paper.file_name)
  const hasAbstract = missing.some((paper) => !paper.file_name)
  if (papers.length < 2) return <p>Pick at least one more paper.</p>
  return (
    <section className="panel" aria-labelledby="costs">
      <h2 id="costs">This needs {count(missing.length + 1, 'Gemini request')}</h2>
      <p>
        {missing.length > 0
          ? `${count(missing.length, 'paper')} without a profile, one request each, and one request to compare.`
          : 'All these papers have a profile already, so it is only one request to compare them.'}{' '}
        A free key allows about 20 a day for each of Google’s AI models.
      </p>
      {hasPdf && (
        <p>
          <strong>The text of your PDFs goes to Google.</strong> On a free key, Google may use it to
          improve its products, and people at Google may read it. Do not send a paper that is
          secret, not published yet, or full of personal details.
        </p>
      )}
      {!hasPdf && (
        <p>
          The profiles{hasAbstract && ' and abstracts'} go to Google, which may use them to improve
          its products.
        </p>
      )}
      {hasAbstract && (
        <p>
          An abstract leaves a lot out, so “Abstract only” papers will show less. Add their PDFs
          under <a href="#">Find papers</a> for a fuller comparison.
        </p>
      )}
      {missing.length > 0 && <p>Papers that get a profile are also saved in My papers.</p>}
      <button type="button" className="primary" onClick={onStart}>
        Compare {count(papers.length, 'paper')}
      </button>
    </section>
  )
}

function EarlierComparisons() {
  const [comparisons, setComparisons] = useState<Comparison[]>([])
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    listComparisons()
      .then((found) => isOpen && setComparisons(found))
      .catch((error: unknown) => isOpen && setProblem(explain(error)))
    return () => {
      isOpen = false
    }
  }, [])

  function remove(id: number) {
    if (!window.confirm('Delete this comparison? The papers and their profiles stay.')) return
    setProblem('')
    deleteComparison(id)
      .then(() => setComparisons((all) => all.filter((one) => one.id !== id)))
      .catch((error: unknown) => setProblem(explain(error)))
  }

  if (comparisons.length === 0 && !problem) return null
  return (
    <section aria-labelledby="earlier">
      <h2 id="earlier">Earlier comparisons</h2>
      <p className="facts">Opening one uses no Gemini requests.</p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <ul className="papers">
        {comparisons.map(({ id, made_at, result }) => (
          <li key={id}>
            <a href={`#comparison/${id}`}>
              {result.papers[0].title} and {count(result.papers.length - 1, 'other paper')}
            </a>
            <p className="row facts">
              <span>{new Date(made_at).toLocaleDateString('en', { dateStyle: 'medium' })}</span>
              <button type="button" className="link" onClick={() => remove(id)}>
                Delete
              </button>
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
