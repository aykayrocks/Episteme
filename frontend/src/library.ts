import { createContext, useContext } from 'react'
import type { Collection, Paper, SavedComparison } from './api.ts'

/** What the user keeps, and what they want to compare. Every part of the page reads it from here, so they always agree. */
export type Library = {
  /** null means that it has not arrived yet. */
  papers: Paper[] | null
  collections: Collection[]
  /** The comparison list, oldest first. Its papers may or may not be saved. */
  listed: Paper[] | null
  savedComparisons: SavedComparison[]
  /** Set when the library could not be read. */
  problem: string | null
  reload: () => Promise<void>
  /** Add what the library knows about a paper: whether it is saved or listed, and where. */
  withLatest: (paper: Paper) => Paper
}

export const LibraryContext = createContext<Library | null>(null)

/** Every tag in use, in alphabetical order. */
export function listTags(papers: Paper[] | null): string[] {
  const tags = new Set((papers ?? []).flatMap((paper) => paper.tags))
  return [...tags].sort((a, b) => a.localeCompare(b))
}

export function useLibrary(): Library {
  const library = useContext(LibraryContext)
  if (!library) throw new Error('useLibrary needs a LibraryProvider around it.')
  return library
}
