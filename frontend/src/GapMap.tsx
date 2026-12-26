import { useState } from 'react'
import type { SharedItem } from './api.ts'
import { collectProof, meet, type Compared } from './findGaps.ts'
import { Proof } from './Proof.tsx'
import { TOPICS, type Topic } from './topics.ts'

// A bigger map does not fit on a laptop. The things that most papers have come first.
const MOST_ROWS = 8
const MOST_COLUMNS = 5

const ALL = Object.keys(TOPICS) as Topic[]

/** The columns to start with: those that show the most possible gaps next to the first rows. */
function pickColumns(result: Compared, [across, ...others]: Topic[]): Topic {
  const gaps = (down: Topic) =>
    result.topics[across]
      .slice(0, MOST_ROWS)
      .flatMap((row) =>
        result.topics[down]
          .slice(0, MOST_COLUMNS)
          .filter((column) => meet(result, [across, row], [down, column]).state === 'open'),
      ).length
  return others.toSorted((a, b) => gaps(b) - gaps(a))[0]
}

/** How many papers have two things at once. An empty box is where a gap may be. */
export function GapMap({ result }: { result: Compared }) {
  const filled = ALL.filter((topic) => result.topics[topic].length > 0)
  const [across, setAcross] = useState<Topic>(filled[0])
  const [chosenDown, setDown] = useState<Topic>(() => pickColumns(result, filled))
  const [chosen, setChosen] = useState<[string, string] | null>(null)

  if (filled.length < 2) {
    return <p>Episteme found too little in these papers to draw a map. Look at them side by side.</p>
  }

  const down = chosenDown === across ? filled.find((topic) => topic !== across)! : chosenDown
  const rows = result.topics[across].slice(0, MOST_ROWS)
  const columns = result.topics[down].slice(0, MOST_COLUMNS)
  const isShortened =
    rows.length < result.topics[across].length || columns.length < result.topics[down].length

  // Without a choice, start with a box that says something.
  const boxes = rows.flatMap((row) => columns.map((column) => [row, column] as const))
  const stateOf = (row: SharedItem, column: SharedItem) => meet(result, [across, row], [down, column])
  const [row, column] =
    boxes.find(([one, other]) => one.name === chosen?.[0] && other.name === chosen[1]) ??
    boxes.find(([one, other]) => stateOf(one, other).state === 'open') ??
    boxes[0]

  function choice(label: string, value: Topic, choose: (topic: Topic) => void, others: Topic[]) {
    return (
      <label>
        {label}
        <select value={value} onChange={(event) => choose(event.target.value as Topic)}>
          {others.map((topic) => (
            <option key={topic} value={topic}>
              {TOPICS[topic].title}
            </option>
          ))}
        </select>
      </label>
    )
  }

  return (
    <>
      <div className="filters">
        {choice('Rows', across, setAcross, filled)}
        {choice(
          'Columns',
          down,
          setDown,
          filled.filter((topic) => topic !== across),
        )}
      </div>
      <div className="gap-map-page">
        <div>
          <div className="map-scroll" role="region" aria-label="Map of gaps" tabIndex={0}>
            <table className="gap-map">
              <thead>
                <tr>
                  <td />
                  {columns.map(({ name }) => (
                    <th key={name} scope="col">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((one) => (
                  <tr key={one.name}>
                    <th scope="row">{one.name}</th>
                    {columns.map((other) => {
                      const { state, paperIds } = stateOf(one, other)
                      return (
                        <td key={other.name}>
                          <button
                            type="button"
                            className={`box ${state}`}
                            style={{ '--strength': paperIds.length / result.papers.length } as object}
                            aria-pressed={one === row && other === column}
                            aria-label={`${one.name} and ${other.name}: ${
                              paperIds.length > 0 ? count(paperIds.length) : SIGNS[state].long
                            }`}
                            onClick={() => setChosen([one.name, other.name])}
                          >
                            {paperIds.length || SIGNS[state].short}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="facts">
            Each number is how many of the {result.papers.length} papers have both. “None here” may be
            a gap. “?” means that a paper may have both, but does not say so clearly.
            {isShortened && ' The map shows only the things that most papers have.'}
          </p>
        </div>
        <Box result={result} one={row} other={column} meeting={stateOf(row, column)} />
      </div>
    </>
  )
}

const SIGNS = {
  papers: { short: '', long: '' },
  open: { short: 'None here', long: 'none here' },
  unclear: { short: '?', long: 'not clear' },
  nothing: { short: '–', long: 'none, and each is in one paper only' },
}

const count = (number: number) => `${number} ${number === 1 ? 'paper' : 'papers'}`

type BoxProps = {
  result: Compared
  one: SharedItem
  other: SharedItem
  meeting: ReturnType<typeof meet>
}

/** What is behind the chosen box. */
function Box({ result, one, other, meeting: { state, paperIds } }: BoxProps) {
  const all = result.papers.length
  const text = {
    papers: `Among the ${all} papers analysed, ${count(paperIds.length)} ${paperIds.length === 1 ? 'has' : 'have'} both.`,
    open: `Among the ${all} papers analysed, none was found with both. Papers outside your list may have them.`,
    unclear: `No paper was found with both. But at least one of these papers says nothing clear about it, so this is not a gap yet. Open the paper to check.`,
    nothing: `No paper was found with both. Each of the two is in only one of your papers, so this says little.`,
  }[state]
  const withPdf = new Set(result.papers.filter((paper) => paper.has_pdf).map((paper) => paper.id))
  return (
    <section className="panel box-panel" aria-live="polite">
      <h3>
        {one.name} and {other.name}
      </h3>
      <p>{text}</p>
      <Proof
        proof={collectProof(result, [one, other], state === 'papers' ? paperIds : undefined)}
        withPdf={withPdf}
      />
    </section>
  )
}
