import type { SearchForm } from './api.ts'
import { ALL_SOURCES } from './sources.ts'

/** A search with nothing typed and no filter chosen. */
export const EMPTY_FORM: SearchForm = {
  words: '',
  by: 'words',
  author: '',
  yearFrom: '',
  yearTo: '',
  sort: 'best',
  kind: '',
  field: '',
  sources: ALL_SOURCES,
  hasPdf: false,
  hasAbstract: false,
}
