import { useEffect, useRef, useState } from 'react'
import { useAccount } from './account.ts'
import { Problem, readPdfText, UNREADABLE, type PaperText } from './api.ts'

type Props = {
  paperId: number
  /** The page of a quote. The text opens there. */
  page?: number
}

/** Shows what Episteme can read in a PDF, so the user can compare it with the PDF itself. */
export function TextPage({ paperId, page: wanted }: Props) {
  const { is_online } = useAccount()
  const wantedPage = useRef<HTMLElement>(null)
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

  useEffect(() => {
    if (!text) return
    wantedPage.current?.scrollIntoView()
    wantedPage.current?.focus({ preventScroll: true })
  }, [text])

  if (problem) return <p className="problem">{problem}</p>
  if (!text) return <p role="status">Reading your PDF…</p>

  const isEmpty = text.pages.every((page) => page.paragraphs.length === 0)
  const unreadable = text.pages
    .filter((page) => page.paragraphs.some((paragraph) => paragraph.includes(UNREADABLE)))
    .map((page) => page.number)
  return (
    <article className="page-text">
      <h2 className="page-title">{text.title}</h2>
      {is_online && (
        <p className="facts">
          Episteme keeps only the text of a PDF. For figures and tables, open your own copy.{' '}
          <a href={`#paper/${paperId}`}>Go to this paper</a>
        </p>
      )}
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
            <section
              key={page.number}
              ref={page.number === wanted ? wantedPage : undefined}
              tabIndex={page.number === wanted ? -1 : undefined}
              aria-label={`Page ${page.number}`}
            >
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
