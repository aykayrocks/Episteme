import { useState } from 'react'
import type { TrendCell, TrendPaper, TrendReport, TrendRow } from './api.ts'
import { EvidenceList } from './TrendEvidence.tsx'
import { number, sayChange, showShare, showShares, showYears } from './trendWords.ts'

type Result = TrendReport['result']
type Period = Result['periods'][number]

/** One column for each year. The last year is paler, because it was not over yet. */
export function YearChart({ years }: { years: Result['years'] }) {
  const most = Math.max(...years.map((one) => one.papers))
  const last = years.length - 1
  // Numbers above 20 or 30 columns would run into each other.
  const isNarrow = years.length > 10
  return (
    <figure className="trend-years">
      <div className="trend-columns">
        {years.map((one, place) => (
          <div key={one.year} className="trend-column" title={`${one.year}: ${one.papers} papers`}>
            <span className="trend-value">
              {(!isNarrow || one.papers === most) && number(one.papers)}
            </span>
            <span
              className={place === last ? 'trend-bar trend-unfinished' : 'trend-bar'}
              style={{ height: `${(one.papers / most) * 9}rem` }}
            />
            <span className="trend-year">
              {(!isNarrow || (last - place) % 5 === 0) && one.year}
            </span>
          </div>
        ))}
      </div>
      <figcaption className="facts">
        Papers in OpenAlex for each year. The paler column was not a whole year yet when this
        report was made.
      </figcaption>
      <details>
        <summary>See the numbers</summary>
        <table>
          <thead>
            <tr>
              <th>Year</th>
              <th>Papers</th>
              <th>Of every 100,000 papers</th>
            </tr>
          </thead>
          <tbody>
            {years.map((one) => (
              <tr key={one.year}>
                <td>{one.year}</td>
                <td>{number(one.papers)}</td>
                <td>{showShare(one.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

type RowsProps = { rows: TrendRow[]; periods: Period[]; papers: TrendPaper[] }

/** One line for each thing, with its share of the papers in each period. Each line opens. */
export function PeriodRows({ rows, periods, papers }: RowsProps) {
  const shares = showShares(rows, periods)
  return (
    <div className="trend-rows">
      <div className="trend-row trend-head" aria-hidden="true">
        <span />
        {periods.map((one) => (
          <span key={one.year_from}>{showYears(one)}</span>
        ))}
        <span />
      </div>
      {rows.map((row, place) => (
        <details key={row.name}>
          <summary className="trend-row" title={`${row.count} of ${papers.length} papers`}>
            <span className="bar-name">{row.name}</span>
            {shares[place].map(({ text, strength }, i) => (
              <span
                key={periods[i].year_from}
                className="trend-cell"
                title={`${showYears(periods[i])}: ${row.periods[i]} of ${periods[i].papers} papers`}
                // At most half of the accent colour, so the number on it stays easy to read.
                style={{ '--strength': `${strength * 50}%` } as React.CSSProperties}
              >
                <span className="for-screen-readers">{showYears(periods[i])}: </span>
                {text}
              </span>
            ))}
            <span className="trend-change">{sayChange(row)}</span>
          </summary>
          <EvidenceList evidence={row.evidence} papers={papers} count={row.count} />
        </details>
      ))}
    </div>
  )
}

type BarsProps = { rows: { name: string; count: number }[] }

/** Plain bars, for counts that have no papers behind them on this page. */
export function CountBars({ rows }: BarsProps) {
  const most = Math.max(1, ...rows.map((row) => row.count))
  return (
    <ul className="trend-bars">
      {rows.map((row) => (
        <li key={row.name} title={`${row.name}: ${number(row.count)} papers`}>
          <span>{row.name}</span>
          <span className="bar-line">
            <span className="bar-fill" style={{ width: `${(row.count / most) * 80}%` }} />
            <span className="bar-count">{number(row.count)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Which methods appear together. Click a number to see the papers. */
export function MethodGrid({ grid, papers }: { grid: TrendCell[]; papers: TrendPaper[] }) {
  const [open, setOpen] = useState<TrendCell | null>(null)
  const names = [...new Set(grid.flatMap((cell) => [cell.first, cell.second]))]
  const most = Math.max(1, ...grid.map((cell) => cell.count))
  return (
    <>
      <div className="trend-scroll">
        <table className="trend-grid">
          <thead>
            <tr>
              <td />
              {names.slice(0, -1).map((name, place) => (
                <th key={name} scope="col" title={name}>
                  {place + 1}
                  <span className="for-screen-readers"> {name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {names.map((name, row) => (
              <tr key={name}>
                <th scope="row">
                  {row + 1}. {name}
                </th>
                {names.slice(0, row).map((other) => {
                  const cell = grid.find((one) => one.first === other && one.second === name)
                  if (!cell) return <td key={other} />
                  return (
                    <td key={other}>
                      <button
                        type="button"
                        className="trend-cell"
                        aria-label={`${other} with ${name}: ${cell.count} papers`}
                        title={`${other} with ${name}: ${cell.count} papers`}
                        aria-pressed={open === cell}
                        disabled={cell.count === 0}
                        style={
                          { '--strength': `${(cell.count / most) * 50}%` } as React.CSSProperties
                        }
                        onClick={() => setOpen(open === cell ? null : cell)}
                      >
                        {cell.count}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <section aria-label={`${open.first} with ${open.second}`}>
          <h3>
            {open.first} with {open.second}
          </h3>
          <EvidenceList evidence={open.evidence} papers={papers} count={open.count} />
        </section>
      )}
    </>
  )
}
