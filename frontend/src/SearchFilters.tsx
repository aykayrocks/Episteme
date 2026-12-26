import type { SearchForm } from './api.ts'
import { FIELDS } from './fields.ts'
import { SOURCES } from './sources.ts'

// The names on the left must match KINDS in the backend's openalex.py.
const KINDS = {
  article: 'Journal article',
  conference: 'Conference paper',
  review: 'Review of other papers',
  preprint: 'Preprint',
  book: 'Book or chapter',
  thesis: 'Thesis',
}

type Props = {
  form: SearchForm
  onType: (changed: Partial<SearchForm>) => void
  onChoose: (changed: Partial<SearchForm>) => void
}

/**
 * The order and the filters. When searching by words they apply to every paper in OpenAlex. When
 * searching by meaning, some of them apply only to the closest papers.
 */
export function SearchFilters({ form, onType, onChoose }: Props) {
  return (
    <div className="filters search-filters" role="group" aria-labelledby="filters-title">
      <h2 id="filters-title">Filters</h2>
      <SourceChoice chosen={form.sources} onChoose={(sources) => onChoose({ sources })} />
      <label>
        Sort by
        <select value={form.sort} onChange={(event) => onChoose({ sort: event.target.value })}>
          <option value="best">Best match</option>
          <option value="newest">Newest</option>
          <option value="cited">Most cited</option>
        </select>
      </label>
      <label>
        Type
        <select value={form.kind} onChange={(event) => onChoose({ kind: event.target.value })}>
          <option value="">Any</option>
          {Object.entries(KINDS).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Field
        <select value={form.field} onChange={(event) => onChoose({ field: event.target.value })}>
          <option value="">Any</option>
          {FIELDS.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={form.hasPdf}
          onChange={(event) => onChoose({ hasPdf: event.target.checked })}
        />
        Free PDF
      </label>
      <label>
        <input
          type="checkbox"
          checked={form.hasAbstract}
          onChange={(event) => onChoose({ hasAbstract: event.target.checked })}
        />
        Has an abstract
      </label>
      <label>
        From year
        <input
          type="number"
          min="1000"
          max="2999"
          value={form.yearFrom}
          onChange={(event) => onType({ yearFrom: event.target.value })}
        />
      </label>
      <label>
        To year
        <input
          type="number"
          min="1000"
          max="2999"
          value={form.yearTo}
          onChange={(event) => onType({ yearTo: event.target.value })}
        />
      </label>
      <label>
        Author
        <input
          type="text"
          maxLength={100}
          value={form.author}
          onChange={(event) => onType({ author: event.target.value })}
        />
      </label>
    </div>
  )
}

type SourceChoiceProps = { chosen: string[]; onChoose: (sources: string[]) => void }

/** "All sources" is ticked as long as nothing else is, so there is always an answer to "from". */
function SourceChoice({ chosen, onChoose }: SourceChoiceProps) {
  return (
    <fieldset className="sources">
      <legend>Show papers from</legend>
      <label>
        <input type="checkbox" checked={chosen.length === 0} onChange={() => onChoose([])} />
        All sources
      </label>
      {Object.entries(SOURCES).map(([source, name]) => (
        <label key={source}>
          <input
            type="checkbox"
            checked={chosen.includes(source)}
            onChange={(event) =>
              onChoose(
                event.target.checked
                  ? [...chosen, source]
                  : chosen.filter((other) => other !== source),
              )
            }
          />
          {name}
        </label>
      ))}
    </fieldset>
  )
}
