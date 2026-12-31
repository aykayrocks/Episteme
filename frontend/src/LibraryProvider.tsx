import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  listCollections,
  listComparisonList,
  listSavedComparisons,
  listSavedPapers,
  Problem,
  type Collection,
  type Paper,
  type SavedComparison,
} from './api.ts'
import { LibraryContext } from './library.ts'

/** Without its PDF, Episteme can download a free copy again. */
function withoutPdf({ full_text, pdf_url }: Paper): Paper['full_text'] {
  if (full_text !== 'yours' && full_text !== 'found') return full_text
  return pdf_url ? 'online' : 'none'
}

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [papers, setPapers] = useState<Paper[] | null>(null)
  const [listed, setListed] = useState<Paper[] | null>(null)
  const [collections, setCollections] = useState<Collection[]>([])
  const [savedComparisons, setSavedComparisons] = useState<SavedComparison[]>([])
  const [problem, setProblem] = useState<string | null>(null)

  const reload = useCallback(
    () =>
      Promise.all([
        listSavedPapers(),
        listCollections(),
        listComparisonList(),
        listSavedComparisons(),
      ])
        .then(([newPapers, newCollections, newListed, newSaved]) => {
          setPapers(newPapers)
          setCollections(newCollections)
          setListed(newListed)
          setSavedComparisons(newSaved)
          setProblem(null)
        })
        .catch((error: unknown) =>
          setProblem(error instanceof Problem ? error.message : 'Something went wrong.'),
        ),
    [],
  )

  useEffect(() => {
    void reload()
  }, [reload])

  const library = useMemo(() => {
    const known = new Map([...(papers ?? []), ...(listed ?? [])].map((one) => [one.id, one]))
    const notKept = {
      is_saved: false,
      is_listed: false,
      collection_ids: [],
      file_name: null,
      has_profile: false,
      notes: [],
      saved_method: null,
      tags: [],
      reading_status: null,
      reading_since: null,
    }
    const withLatest = (paper: Paper) =>
      papers ? (known.get(paper.id) ?? { ...paper, ...notKept, full_text: withoutPdf(paper) }) : paper
    return { papers, listed, collections, savedComparisons, problem, reload, withLatest }
  }, [papers, listed, collections, savedComparisons, problem, reload])

  return <LibraryContext value={library}>{children}</LibraryContext>
}
