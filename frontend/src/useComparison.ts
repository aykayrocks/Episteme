import { useEffect, useState } from 'react'
import { listComparisons, Problem, type Comparison } from './api.ts'

type State = { comparison: Comparison | null; isLoading: boolean; problem: string }

/** One finished comparison, or the newest if no ID is given. */
export function useComparison(id: number | null): State {
  const [state, setState] = useState<State>({ comparison: null, isLoading: true, problem: '' })

  useEffect(() => {
    let isOpen = true
    listComparisons()
      .then((all) => {
        if (!isOpen) return
        // The backend sends the newest first.
        const comparison = (id === null ? all[0] : all.find((one) => one.id === id)) ?? null
        const problem = id !== null && !comparison ? 'This comparison no longer exists.' : ''
        setState({ comparison, isLoading: false, problem })
      })
      .catch((error: unknown) => {
        const problem = error instanceof Problem ? error.message : 'Something went wrong.'
        if (isOpen) setState({ comparison: null, isLoading: false, problem })
      })
    return () => {
      isOpen = false
    }
  }, [id])

  return state
}
