import type { SearchForm } from './api.ts'

// The names on the left must match KINDS in the backend's openalex.py.
const KINDS = {
  article: 'Journal article',
  conference: 'Conference paper',
  review: 'Review of other papers',
  preprint: 'Preprint',
  book: 'Book or chapter',
  thesis: 'Thesis',
}

// OpenAlex's own fields, with its numbers.
const FIELDS: [string, string][] = [
  ['11', 'Agriculture and biology'],
  ['12', 'Arts and humanities'],
  ['13', 'Biochemistry, genetics and molecular biology'],
  ['14', 'Business and management'],
  ['15', 'Chemical engineering'],
  ['16', 'Chemistry'],
  ['17', 'Computer science'],
  ['18', 'Decision sciences'],
  ['35', 'Dentistry'],
  ['19', 'Earth and planetary sciences'],
  ['20', 'Economics and finance'],
  ['21', 'Energy'],
  ['22', 'Engineering'],
  ['23', 'Environmental science'],
  ['36', 'Health professions'],
  ['24', 'Immunology and microbiology'],
  ['25', 'Materials science'],
  ['26', 'Mathematics'],
  ['27', 'Medicine'],
  ['28', 'Neuroscience'],
  ['29', 'Nursing'],
  ['30', 'Pharmacology and toxicology'],
  ['31', 'Physics and astronomy'],
  ['32', 'Psychology'],
  ['33', 'Social sciences'],
  ['34', 'Veterinary science'],
]

type Props = {
  form: SearchForm
  onType: (changed: Partial<SearchForm>) => void
  onChoose: (changed: Partial<SearchForm>) => void
}

/** The order and the filters. They apply to every paper in OpenAlex, not only the ones shown. */
export function SearchFilters({ form, onType, onChoose }: Props) {
  return (
    <div className="filters">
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
