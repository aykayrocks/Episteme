import { useEffect, useState } from 'react'
import { findFreePdf, Problem, type FreePdf } from './api.ts'
import { scholarLink } from './scholar.ts'

type Props = {
  paperId: number
  /** Leave Episteme for this address. The tests replace it. */
  onFound?: (address: string) => void
}

/**
 * Opens a free copy of a paper. The website that has it may be down, and the browser would then
 * show only an error such as "503". So the backend first looks for a copy that works.
 */
export function FreePdfPage({ paperId, onFound = leaveFor }: Props) {
  const [reply, setReply] = useState<FreePdf | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let isOpen = true
    findFreePdf(paperId)
      .then((found) => {
        if (!isOpen) return
        setReply(found)
        if (found.address) onFound(found.address)
      })
      .catch((error: unknown) => {
        if (isOpen) setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
      })
    return () => {
      isOpen = false
    }
  }, [paperId, onFound])

  if (problem) return <p className="problem">{problem}</p>
  if (!reply) return <p role="status">Opening the free PDF…</p>

  // Some websites send a file to download, and then this page stays on the screen.
  if (reply.address) {
    return (
      <p role="status">
        A free copy was found. If it does not open here, look in your browser’s downloads, or{' '}
        <a href={reply.address}>open it again</a>.
      </p>
    )
  }

  return (
    <article>
      <h2 className="page-title">{reply.title}</h2>
      <p className="problem" role="alert">
        The free PDF does not open right now. The website that has it, {new URL(reply.known).host},
        is not working or cannot be reached.
      </p>
      <p>
        Episteme looked for another free copy and found none that works. If other websites do not
        open either, check your internet connection.
      </p>
      <ul>
        <li>
          <a href={reply.known}>Try that website anyway</a>. Such problems are often over within a few
          hours.
        </li>
        <li>
          <a href={scholarLink(reply.title)}>Look for the PDF on Google Scholar</a>
        </li>
      </ul>
    </article>
  )
}

/** Take the place of this page, so that the Back button does not lead to it. */
function leaveFor(address: string) {
  window.location.replace(address)
}
