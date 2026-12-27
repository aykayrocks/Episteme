import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import {
  comparePapers,
  deleteComparison,
  emptyComparisonList,
  findMissingFields,
  listComparisonList,
  listComparisons,
  makeUnsavedProfile,
  Problem,
  savePaper,
  takeOffComparison,
  uploadPdf,
  type Comparison,
  type Paper,
  type UploadReply,
} from './api.ts'
import { BackupAI } from './BackupAI.tsx'
import { canTakeOff, describe, hasFullText, isReadable, MOST_PAPERS } from './comparisonList.ts'
import { FieldWarning } from './FieldWarning.tsx'
import { KeyForm } from './KeyForm.tsx'
import { useLibrary } from './library.ts'
import { MorePapers } from './MorePapers.tsx'
import { UploadedPaper } from './UploadedPaper.tsx'
import { useKeepFocus } from './useKeepFocus.ts'

const explain = (error: unknown) =>
  error instanceof Problem ? error.message : 'Something went wrong.'

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`

// More would run into the number of requests that a free key allows in one minute.
const AT_ONCE = 3

/** The comparison list, like a shopping basket: papers to compare, saved or not. */
export function ComparePage() {
  const { listed, problem: libraryProblem, reload } = useLibrary()
  const [upload, setUpload] = useState<UploadReply | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [problem, setProblem] = useState('')
  const [needsKey, setNeedsKey] = useState(false)
  const filePicker = useRef<HTMLInputElement>(null)
  // Comparing takes minutes. If the user leaves in the meantime, we start no more papers.
  const isOpen = useRef(true)
  useKeepFocus(isBusy)

  useEffect(() => {
    isOpen.current = true
    return () => {
      isOpen.current = false
    }
  }, [])

  // Papers stored by an older version of Episteme have no field yet. Without an answer the page
  // still works. It then says "Field unknown".
  const lacksFields =
    listed?.some((paper) => paper.field_ids === null && paper.cited_by_count !== null) ?? false
  useEffect(() => {
    if (lacksFields) findMissingFields().then(reload, () => undefined)
  }, [lacksFields, reload])

  if (!listed) {
    if (!libraryProblem) return <p role="status">Loading…</p>
    return (
      <>
        <p className="problem">{libraryProblem}</p>
        <button type="button" onClick={() => void reload()}>
          Try again
        </button>
      </>
    )
  }

  const readable = listed.filter(isReadable)
  const unreadable = listed.filter((paper) => !isReadable(paper))

  async function change(work: () => Promise<unknown>) {
    setIsBusy(true)
    setProblem('')
    try {
      await work()
    } catch (error) {
      setProblem(explain(error))
    }
    await reload()
    setIsBusy(false)
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setUpload(null)
    void change(async () => setUpload(await uploadPdf(file, 'comparison_list')))
    // Without this, choosing the same file again would do nothing.
    event.target.value = ''
  }

  function empty() {
    if (!canTakeOff(listed ?? [])) return
    setUpload(null)
    void change(emptyComparisonList)
  }

  async function run() {
    setProblem('')
    setNeedsKey(false)
    setProgress('Looking which papers have a profile…')
    let stoppedAt = ''
    try {
      // Ask again, so that we never pay twice for a profile that was made in another window.
      const papers = (await listComparisonList()).filter(isReadable)
      const missing = papers.filter((paper) => !paper.has_profile)
      const waiting = [...missing]
      let finished = 0
      const showProgress = () =>
        setProgress(
          `Reading ${count(missing.length, 'paper')}${missing.length > 1 ? `, up to ${AT_ONCE} at the same time` : ''}. Finished: ${finished} of ${missing.length}.`,
        )
      const failures: unknown[] = []
      /** Read one waiting paper after another, until there are none or something goes wrong. */
      const readNext = async () => {
        while (isOpen.current && failures.length === 0) {
          const paper = waiting.shift()
          if (!paper) return
          try {
            await makeUnsavedProfile(paper.id)
          } catch (error) {
            if (failures.length === 0) stoppedAt = paper.title
            failures.push(error)
            return
          }
          finished += 1
          showProgress()
          await reload()
        }
      }
      if (missing.length > 0) showProgress()
      // Wait for all of them, also after a problem, so that no finished profile is overlooked.
      await Promise.all(Array.from({ length: AT_ONCE }, readNext))
      if (failures.length > 0) throw failures[0]
      if (!isOpen.current) return
      setProgress('Comparing the profiles. This can take three minutes…')
      const comparison = await comparePapers(papers.map((paper) => paper.id))
      if (isOpen.current) window.location.assign(`#comparison/${comparison.id}`)
    } catch (error) {
      const code = error instanceof Problem ? error.code : ''
      if (code === 'key_missing' || code === 'key_refused') setNeedsKey(true)
      // A missing key is not a mistake of the user. The form explains enough.
      if (code !== 'key_missing') {
        setProblem(stoppedAt ? `${explain(error)} It stopped at “${stoppedAt}”.` : explain(error))
      }
    }
    setProgress('')
  }

  return (
    <>
      <h2 className="page-title">Compare papers</h2>
      <p>
        Put papers side by side in a table, and see which methods, datasets, measures, regions and
        assumptions they share. Tick the box in front of any paper in <a href="#question">Question</a> or{' '}
        <a href="#my-papers">My papers</a> to put it on this list, or add a PDF here. Nothing on this
        list goes into My papers unless you save it.
      </p>

      <section aria-labelledby="list">
        <h2 id="list">
          Your comparison list ({listed.length} of at most {MOST_PAPERS})
        </h2>
        {listed.length === 0 ? (
          <p className="facts">The list is empty.</p>
        ) : (
          <ul className="picks">
            {listed.map((paper) => (
              <li key={paper.id}>
                <a href={`#paper/${paper.id}`}>{paper.title}</a>
                <span className="facts">{describe(paper)}</span>
                <div className="row">
                  <button
                    type="button"
                    className="link"
                    aria-label={`Take off: ${paper.title}`}
                    disabled={isBusy || progress !== ''}
                    onClick={() =>
                      canTakeOff([paper]) && void change(() => takeOffComparison(paper.id))
                    }
                  >
                    Take off
                  </button>
                  {paper.is_saved ? (
                    <span className="facts">Saved in My papers</span>
                  ) : (
                    <button
                      type="button"
                      className="link"
                      aria-label={`Save: ${paper.title}`}
                      disabled={isBusy}
                      onClick={() => void change(() => savePaper(paper.id))}
                    >
                      Save
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="row actions">
          <input
            ref={filePicker}
            type="file"
            accept="application/pdf,.pdf"
            aria-label="PDF file to compare"
            hidden
            onChange={chooseFile}
          />
          <button
            type="button"
            disabled={isBusy || progress !== '' || listed.length >= MOST_PAPERS}
            onClick={() => filePicker.current?.click()}
          >
            Add a PDF
          </button>
          {listed.length > 0 && (
            <button type="button" disabled={isBusy || progress !== ''} onClick={empty}>
              Empty the list
            </button>
          )}
        </div>
        <AbstractOnly papers={readable} />
      </section>
      {upload && listed.some((paper) => paper.id === upload.paper.id) && (
        <UploadedPaper
          upload={upload}
          onChanged={(reply) => void change(async () => setUpload(reply))}
        />
      )}

      <FieldWarning papers={readable} />
      {!progress && !needsKey && <MorePapers papers={listed} onSaved={() => void reload()} />}
      {listed.length > 0 && !progress && !needsKey && (
        <Costs papers={readable} leftOut={unreadable} onStart={() => void run()} />
      )}
      {/* Always on the page, because a screen reader only speaks up when its text changes. */}
      <div role="status">
        {progress && (
          <div className="panel">
            <p>{progress}</p>
            <p className="facts">
              A paper can take several minutes when Google’s AI is busy. Keep this page open. If you
              leave, it stops after the papers it is reading, and finished profiles are kept.
            </p>
          </div>
        )}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
          {problem.includes('It stopped at') &&
            ' Finished profiles are kept, so you can go on later without using requests on them again.'}
        </p>
      )}
      {needsKey && <KeyForm service="gemini" takesFocus onSaved={() => void run()} />}
      <EarlierComparisons />
    </>
  )
}

/** Explains the words "Abstract only" in the list, and what the user can do about it. */
function AbstractOnly({ papers }: { papers: Paper[] }) {
  if (papers.every(hasFullText)) return null
  return (
    <p>
      <strong>What does “Abstract only” mean?</strong> Episteme could not get the whole paper for free,
      so it reads only the abstract, the short summary at the start. It still compares the paper, but
      it will find less in it. If you have the PDF, press <strong>Add a PDF</strong> and Episteme
      reads all of it.
    </p>
  )
}

type CostsProps = { papers: Paper[]; leftOut: Paper[]; onStart: () => void }

/** Says what a comparison takes from the free allowance, and what goes to Google. */
function Costs({ papers, leftOut, onStart }: CostsProps) {
  const missing = papers.filter((paper) => !paper.has_profile)
  const hasOwnPdf = missing.some((paper) => paper.full_text === 'yours')
  const hasOnline = missing.some((paper) => paper.full_text === 'online')
  const leftOutNote = leftOut.length > 0 && (
    <p>
      <strong>Left out:</strong> {leftOut.map((paper) => paper.title).join('; ')}. Episteme has no
      abstract and no PDF to read. Press <strong>Add a PDF</strong> to include{' '}
      {leftOut.length === 1 ? 'it' : 'them'}.
    </p>
  )
  if (papers.length < 2) {
    return (
      <>
        {leftOutNote}
        <p>
          {papers.length === 0
            ? 'Add at least two papers that Episteme can read.'
            : 'Add at least one more paper that Episteme can read.'}
        </p>
      </>
    )
  }
  return (
    <section className="panel" aria-labelledby="costs">
      <h2 id="costs">This needs {count(missing.length + 1, 'Gemini request')}</h2>
      <p>
        {missing.length > 0
          ? `${missing.length === 1 ? '1 paper has no profile yet, which takes one request' : `${missing.length} papers have no profile yet, which takes one request each`}. Comparing takes one more.`
          : 'All these papers have a profile already, so it is only one request to compare them.'}{' '}
        A free key allows about 20 a day for each of Google’s AI models. If a model is slow, Episteme
        asks the next one too, which takes an extra request.
      </p>
      {hasOnline && (
        <p>
          Episteme first downloads the free papers for you and reads them in full. If a website
          refuses, it reads the abstract instead and tells you.
        </p>
      )}
      {hasOwnPdf && (
        <p>
          <strong>The text of your PDFs goes to Google.</strong> On a free key, Google may use it to
          improve its products, and people at Google may read it. Do not send a paper that is
          secret, not published yet, or full of personal details.
        </p>
      )}
      {!hasOwnPdf && (
        <p>
          The {missing.length > 0 ? 'text of these papers and their profiles' : 'profiles'} go to
          Google, which may use them to improve its products.
        </p>
      )}
      {leftOutNote}
      <BackupAI />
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
