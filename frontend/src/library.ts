import { createContext, useContext } from 'react'
import type { Collection, Paper } from './api.ts'

/** What the user keeps. Every part of the page reads it from here, so they always agree. */
export type Library = {
  /** null means that it has not arrived yet. */
  papers: Paper[] | null
  collections: Collection[]
  /** Set when the library could not be read. */
  problem: string | null
  reload: () => Promise<void>
  /** Add what the library knows about a paper: whether it is saved, and where. */
  withLatest: (paper: Paper) => Paper
}

export const LibraryContext = createContext<Library | null>(null)

export function useLibrary(): Library {
  const library = useContext(LibraryContext)
  if (!library) throw new Error('useLibrary needs a LibraryProvider around it.')
  return library
}
