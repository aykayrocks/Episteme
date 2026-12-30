import { useState } from 'react'
import type { SearchForm } from './api.ts'
import { Explained } from './Explained.tsx'
import { FIELDS } from './fields.ts'
import { EMPTY_FORM } from './searchForm.ts'
import { ALL_SOURCES, SOURCES } from './sources.ts'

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
 * The filters. SortBar.tsx has the ones that people need most. When searching by words they apply to every paper in OpenAlex. When
 * searching by meaning, some of them apply only to the closest papers.
 */
export function SearchFilters({ form, onType, onChoose }: Props) {
  // Where the filters stand above the papers, they are folded, so that the papers are in sight.
  // index.css shows the button only there.
  const [isOpen, setIsOpen] = useState(false)
  // Says so when a folded filter changes the results.
  const inUse = [form.yearTo, form.kind, form.field, form.hasAbstract].filter(Boolean).length
  const hasAllSources = ALL_SOURCES.every((source) => form.sources.includes(source))
  const allInUse = inUse + [form.yearFrom, form.author, !hasAllSources].filter(Boolean).length
  return (
    <div
      className={`filters search-filters${isOpen ? ' is-open' : ''}`}
      role="group"
      aria-labelledby="filters-title"
    >
      <button
        type="button"
        className="fold-filters"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        Filters{allInUse > 0 && ` (${allInUse} in use)`}
      </button>
      <h2 id="filters-title">Filters</h2>
      <button
        type="button"
        className="link clear-filters"
        onClick={() => onChoose({ ...EMPTY_FORM, words: form.words, by: form.by })}
      >
        Clear filters
      </button>
      <SourceChoice ticked={form.sources} onChoose={(sources) => onChoose({ sources })} />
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
        Author
        <input
          type="text"
          maxLength={100}
          value={form.author}
          onChange={(event) => onType({ author: event.target.value })}
        />
      </label>
      <details className="more-filters">
        <summary>More filters{inUse > 0 && ` (${inUse} in use)`}</summary>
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
            checked={form.hasAbstract}
            onChange={(event) => onChoose({ hasAbstract: event.target.checked })}
          />
          Has an abstract
        </label>
      </details>
    </div>
  )
}

type SourceChoiceProps = { ticked: string[]; onChoose: (sources: string[]) => void }

/** "All sources" ticks or unticks every box. It is ticked as long as all the others are. */
function SourceChoice({ ticked, onChoose }: SourceChoiceProps) {
  function box(source: string, name: string, describedBy?: string) {
    return (
      <label key={source}>
        <input
          type="checkbox"
          checked={ticked.includes(source)}
          onChange={(event) =>
            onChoose(
              event.target.checked
                ? [...ticked, source]
                : ticked.filter((other) => other !== source),
            )
          }
          aria-describedby={describedBy}
        />
        {name}
      </label>
    )
  }

  return (
    <fieldset className="sources">
      <legend>Show papers from</legend>
      <label>
        <input
          type="checkbox"
          checked={ALL_SOURCES.every((source) => ticked.includes(source))}
          onChange={(event) => onChoose(event.target.checked ? ALL_SOURCES : [])}
        />
        All sources
      </label>
      <Explained
        id="about-openalex"
        question="What does OpenAlex mean?"
        explanation={
          <>
            OpenAlex is one big collection. It already includes almost every paper from arXiv, PubMed
            and Crossref. While it is ticked, you see everything, and the other boxes change nothing.
            <span className="example">
              To see only arXiv papers, untick All sources and then tick arXiv.
            </span>
          </>
        }
      >
        {box('openalex', 'OpenAlex', 'about-openalex')}
      </Explained>
      {Object.entries(SOURCES).map(([source, name]) => box(source, name))}
    </fieldset>
  )
}
