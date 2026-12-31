import { useState } from 'react'
import { Problem } from './api.ts'
import { useLibrary } from './library.ts'
import { useKeepFocus } from './useKeepFocus.ts'

/** For changing a saved paper: does the work, then shows its result on every page. */
export function useWork() {
  const { reload } = useLibrary()
  const [isBusy, setIsBusy] = useState(false)
  const [message, setMessage] = useState('')
  useKeepFocus(isBusy)

  /** Resolves to true if it worked. */
  async function run(work: () => Promise<unknown>): Promise<boolean> {
    let worked = true
    setIsBusy(true)
    setMessage('')
    try {
      await work()
    } catch (error) {
      worked = false
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
    }
    await reload()
    setIsBusy(false)
    return worked
  }

  return { run, isBusy, message }
}
