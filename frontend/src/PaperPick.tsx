import { useState } from 'react'
import { addToComparison, Problem, takeOffComparison, type Paper } from './api.ts'
import { canTakeOff } from './comparisonList.ts'
import { useLibrary } from './library.ts'
import { useKeepFocus } from './useKeepFocus.ts'

type Props = { paper: Paper; titleId: string }

/** The box in front of a paper. Ticking it puts the paper on the comparison list. */
export function PaperPick({ paper, titleId }: Props) {
  const { reload } = useLibrary()
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useKeepFocus(isBusy)

  async function toggle() {
    if (paper.is_listed && !canTakeOff([paper])) return
    setIsBusy(true)
    setProblem('')
    try {
      await (paper.is_listed ? takeOffComparison(paper.id) : addToComparison(paper.id))
    } catch (error) {
      setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
    }
    await reload()
    setIsBusy(false)
  }

  return (
    <>
      <label className="pick">
        <input
          type="checkbox"
          aria-label="Compare"
          aria-describedby={titleId}
          checked={paper.is_listed}
          disabled={isBusy}
          onChange={() => void toggle()}
        />
      </label>
      {problem && (
        <p className="problem pick-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}
