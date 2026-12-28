import { useEffect, useState, type FormEvent } from 'react'
import {
  deleteTrendReport,
  isKeySaved,
  listTrendReports,
  makeTrendReport,
  Problem,
  type TrendReportLine,
} from './api.ts'
import { FIELDS, nameField } from './fields.ts'
import { focusNextTo } from './focusNextTo.ts'
import { KeyForm } from './KeyForm.tsx'
import { useKeepFocus } from './useKeepFocus.ts'

const toProblem = (error: unknown) =>
  error instanceof Problem ? error : new Problem('unknown', 'Something went wrong.')

/** Choose a topic to explore, or open an earlier report. */
export function TrendsPage() {
  const [words, setWords] = useState('')
  const [field, setField] = useState('')
  const [years, setYears] = useState(10)
  const [reports, setReports] = useState<TrendReportLine[]>([])
  const [isBusy, setIsBusy] = useState(false)
  useKeepFocus(isBusy)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [hasKey, setHasKey] = useState<boolean | null>(null)

  useEffect(() => {
    let isOpen = true
    listTrendReports()
      .then((all) => isOpen && setReports(all))
      .catch((error: unknown) => isOpen && setProblem(toProblem(error)))
    isKeySaved('openalex')
      .then((isSaved) => isOpen && setHasKey(isSaved))
      .catch(() => undefined)
    return () => {
      isOpen = false
    }
  }, [])

  async function explore(event: FormEvent) {
    event.preventDefault()
    const cameFrom = window.location.hash
    setIsBusy(true)
    setProblem(null)
    try {
      const report = await makeTrendReport(words, field, years)
      // The user may have gone to another page while they waited.
      if (window.location.hash === cameFrom) window.location.hash = `#trends/${report.id}`
    } catch (error) {
      setProblem(toProblem(error))
    }
    setIsBusy(false)
  }

  async function remove(report: TrendReportLine, card: Element | null) {
    if (!window.confirm(`Delete the report about “${report.words}”?`)) return
    try {
      await deleteTrendReport(report.id)
      focusNextTo(card, 'a')
      setReports((all) => all.filter((one) => one.id !== report.id))
    } catch (error) {
      setProblem(toProblem(error))
    }
  }

  const needsKey = problem?.code === 'key_refused' || (problem?.code === 'limit_reached' && !hasKey)

  return (
    <div className="trends">
      <p>Type a topic to see how it changed over the years, and what is still rare or unknown in it.</p>
      <form className="search" onSubmit={explore}>
        <label htmlFor="trend-topic">Which topic?</label>
        <div className="search-row">
          <input
            id="trend-topic"
            type="search"
            value={words}
            onChange={(event) => setWords(event.target.value)}
            maxLength={200}
            placeholder="Such as sleep and memory"
          />
          <button type="submit" className="primary" disabled={isBusy || !words.trim()}>
            Explore
          </button>
        </div>
        <div className="filters">
          <label>
            Field
            <select value={field} onChange={(event) => setField(event.target.value)}>
              <option value="">Any</option>
              {FIELDS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Years
            <select value={years} onChange={(event) => setYears(Number(event.target.value))}>
              {[10, 20, 30].map((number) => (
                <option key={number} value={number}>
                  Last {number} years
                </option>
              ))}
            </select>
          </label>
        </div>
      </form>
      <div role="status">
        {isBusy && <p>Reading up to 1,000 abstracts. This takes about 10 to 20 seconds…</p>}
        {problem && <p className="problem">{problem.message}</p>}
      </div>
      {needsKey && (
        <KeyForm
          service="openalex"
          takesFocus
          onSaved={() => {
            setHasKey(true)
            setProblem(null)
          }}
        />
      )}
      {reports.length > 0 && (
        <section aria-labelledby="reports">
          <h2 id="reports" className="handwritten">
            Your reports
          </h2>
          <ul className="history">
            {reports.map((report) => (
              <li key={report.id}>
                <a href={`#trends/${report.id}`}>{report.words}</a>
                <p className="row facts">
                  <span>
                    {[
                      report.field && nameField(report.field),
                      `${report.years} years`,
                      new Date(report.made_at).toLocaleDateString('en', { dateStyle: 'medium' }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <button
                    type="button"
                    className="link"
                    aria-label={`Delete: ${report.words}`}
                    onClick={(event) => void remove(report, event.currentTarget.closest('li'))}
                  >
                    Delete
                  </button>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
