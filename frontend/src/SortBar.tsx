import type { SearchForm } from './api.ts'

const THIS_YEAR = new Date().getFullYear()
// This year counts as one of them, although it is not over.
const PERIODS = [
  ['Any year', ''],
  ['Last 3 years', String(THIS_YEAR - 2)],
  ['Last 10 years', String(THIS_YEAR - 9)],
]

type Props = {
  form: SearchForm
  onChoose: (changed: Partial<SearchForm>) => void
}

/** The choices that people need most, right above the papers. Each one searches again. */
export function SortBar({ form, onChoose }: Props) {
  return (
    <div className="sort-bar" role="group" aria-label="Order and choice of papers">
      <label>
        Sort by
        <select value={form.sort} onChange={(event) => onChoose({ sort: event.target.value })}>
          <option value="best">Best match</option>
          <option value="newest">Newest</option>
          <option value="cited">Most cited</option>
        </select>
      </label>
      <div className="periods">
        {PERIODS.map(([name, yearFrom]) => (
          <button
            key={name}
            type="button"
            aria-pressed={form.yearFrom === yearFrom && !form.yearTo}
            onClick={() => onChoose({ yearFrom, yearTo: '' })}
          >
            {name}
          </button>
        ))}
      </div>
      <label>
        <input
          type="checkbox"
          checked={form.hasPdf}
          onChange={(event) => onChoose({ hasPdf: event.target.checked })}
        />
        Only full free PDFs
      </label>
    </div>
  )
}
