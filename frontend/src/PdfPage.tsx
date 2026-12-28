import { useEffect, useState } from 'react'
import { Problem } from './api.ts'
import { readFromDrive } from './pdfs.ts'
import { ConnectDrive } from './AddPdfButton.tsx'

type Props = { paperId: number; page?: number }
type Shown = { title: string; address: string; driveId: string }

/** Shows a PDF from the user's Google Drive, at the page of a quote. Only the website needs it. */
export function PdfPage({ paperId, page = 1 }: Props) {
  const [shown, setShown] = useState<Shown | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)

  useEffect(() => {
    let isOpen = true
    let address = ''
    readFromDrive(paperId)
      .then(({ title, pdf, driveId }) => {
        if (!isOpen) return
        address = URL.createObjectURL(pdf)
        setShown({ title, address, driveId })
      })
      .catch((error: unknown) => {
        if (!isOpen) return
        setProblem(error instanceof Problem ? error : new Problem('unknown', 'Something went wrong.'))
      })
    return () => {
      isOpen = false
      if (address) URL.revokeObjectURL(address)
    }
  }, [paperId])

  if (problem?.code === 'no_drive') return <ConnectDrive />
  if (problem) {
    return (
      <>
        <p className="problem" role="alert">
          {problem.message}
        </p>
        <p>
          <a href={`#paper/${paperId}`}>Go to this paper</a>. Its answers and quotes are still there.
        </p>
      </>
    )
  }
  if (!shown) return <p role="status">Opening the PDF from your Google Drive…</p>
  // Most phones cannot show a PDF inside a page.
  const canShow = navigator.pdfViewerEnabled !== false
  return (
    <article className="pdf-page">
      <h2 className="page-title">{shown.title}</h2>
      <p className="facts">
        <span>Page {page}</span>
        <a
          href={`https://drive.google.com/file/d/${encodeURIComponent(shown.driveId)}/view`}
          target="_blank"
          rel="noreferrer"
        >
          Open it in Google Drive
        </a>
        <a href={`#paper/${paperId}`}>Go to this paper</a>
      </p>
      {canShow ? (
        <iframe title={shown.title} src={`${shown.address}#page=${page}`} />
      ) : (
        <p>
          This browser cannot show a PDF here. Open it in Google Drive, and go to page {page}.
        </p>
      )}
    </article>
  )
}
