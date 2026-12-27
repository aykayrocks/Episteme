import { useEffect, useState } from 'react'
import { Problem, readPdfText, UNREADABLE, type PaperText } from './api.ts'

/** Shows what Episteme can read in a PDF, so the user can compare it with the PDF itself. */
export function TextPage({ paperId }: { paperId: number }) {
  const [text, setText] = useState<PaperText | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [isRaw, setIsRaw] = useState(false)

  useEffect(() => {
    let isOpen = true
    readPdfText(paperId)
      .then((reply) => isOpen && setText(reply))
      .catch((error: unknown) => {
        if (isOpen) setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
      })
    return () => {
      isOpen = false
    }
  }, [paperId])

  if (problem) return <p className="problem">{problem}</p>
  if (!text) return <p role="status">Reading your PDF…</p>

  const isEmpty = text.pages.every((page) => page.paragraphs.length === 0)
  const unreadable = text.pages
    .filter((page) => page.paragraphs.some((paragraph) => paragraph.includes(UNREADABLE)))
    .map((page) => page.number)
  return (
    <article className="page-text">
      <h2 className="page-title">{text.title}</h2>
      {isEmpty ? (
        <p>
          Episteme found no text in this PDF. It may be a scan, which is a picture of each page.
        </p>
      ) : (
        <>
          <div className="row actions" role="group" aria-label="Which text to show">
            <button
              type="button"
              className="chip"
              aria-pressed={!isRaw}
              onClick={() => setIsRaw(false)}
            >
              Cleaned
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={isRaw}
              onClick={() => setIsRaw(true)}
            >
              Before cleaning
            </button>
          </div>
          {text.pages.length < text.page_count && (
            <p>
              This shows the first {text.pages.length} of {text.page_count} pages.
            </p>
          )}
          {unreadable.length > 0 && (
            <p>
              Episteme could not read some symbols. They show as {UNREADABLE} on{' '}
              {unreadable.length === 1 ? 'page' : 'pages'} {unreadable.join(', ')}. Look them up in
              the PDF.
            </p>
          )}
          {text.pages.map((page) => (
            <section key={page.number} aria-label={`Page ${page.number}`}>
              <h3>Page {page.number}</h3>
              {isRaw ? (
                <pre className="raw">{page.before}</pre>
              ) : (
                page.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)
              )}
            </section>
          ))}
        </>
      )}
    </article>
  )
}
