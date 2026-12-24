import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { listCollections, listSavedPapers, Problem, type Collection, type Paper } from './api.ts'
import { LibraryContext } from './library.ts'

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [papers, setPapers] = useState<Paper[] | null>(null)
  const [collections, setCollections] = useState<Collection[]>([])
  const [problem, setProblem] = useState<string | null>(null)

  const reload = useCallback(
    () =>
      Promise.all([listSavedPapers(), listCollections()])
        .then(([newPapers, newCollections]) => {
          setPapers(newPapers)
          setCollections(newCollections)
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
    const saved = new Map(papers?.map((paper) => [paper.id, paper]))
    const notSaved = {
      is_saved: false,
      collection_ids: [],
      file_name: null,
      has_profile: false,
      note: null,
      saved_method: null,
    }
    const withLatest = (paper: Paper) =>
      papers ? (saved.get(paper.id) ?? { ...paper, ...notSaved }) : paper
    return { papers, collections, problem, reload, withLatest }
  }, [papers, collections, problem, reload])

  return <LibraryContext value={library}>{children}</LibraryContext>
}
