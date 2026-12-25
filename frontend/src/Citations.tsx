import { useEffect, useState } from 'react'
import { citePapers, Problem, type CitationFormat, type Citations as Reply } from './api.ts'

const FORMATS: { format: CitationFormat; name: string; file: string }[] = [
  { format: 'apa', name: 'Reference list (APA)', file: 'references.txt' },
  { format: 'ris', name: 'Zotero, Mendeley or EndNote (RIS)', file: 'references.ris' },
  { format: 'bibtex', name: 'LaTeX (BibTeX)', file: 'references.bib' },
]

/** The citations of some papers, to copy or to download. */
export function Citations({ paperIds }: { paperIds: number[] }) {
  const [format, setFormat] = useState<CitationFormat>('apa')
  const ids = paperIds.join(',')

  return (
    <div className="choices">
      <div className="filters">
        <label>
          Format
          <select
            value={format}
            onChange={(event) => setFormat(event.target.value as CitationFormat)}
          >
            {FORMATS.map((one) => (
              <option key={one.format} value={one.format}>
                {one.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <CitationText key={`${format} ${ids}`} ids={ids} format={format} />
    </div>
  )
}

function CitationText({ ids, format }: { ids: string; format: CitationFormat }) {
  const [reply, setReply] = useState<Reply | null>(null)
  const [problem, setProblem] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let isGone = false
    citePapers(ids.split(',').map(Number), format)
      .then((next) => !isGone && setReply(next))
      .catch((error: unknown) => {
        if (!isGone) setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
      })
    return () => {
      isGone = true
    }
  }, [ids, format])

  if (problem) {
    return (
      <p className="problem" role="alert">
        {problem}
      </p>
    )
  }
  if (!reply) return <p>Writing the citations…</p>

  const { text, incomplete } = reply

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setMessage('Copied.')
    } catch {
      setMessage('Your browser did not allow it. Select the text and copy it yourself.')
    }
  }

  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    link.download = FORMATS.find((one) => one.format === format)?.file ?? 'references.txt'
    link.click()
    // The browser needs a moment to start the download.
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  }

  return (
    <>
      <textarea
        className="citations"
        aria-label="Citations"
        readOnly
        rows={Math.min(12, Math.max(4, text.split('\n').length))}
        value={text}
      />
      <div className="row">
        <button type="button" className="small" onClick={() => void copy()}>
          Copy
        </button>
        <button type="button" className="small" onClick={download}>
          Download
        </button>
        <span className="facts" role="status">
          {message}
        </span>
      </div>
      {reply.problem && (
        <p className="problem">
          Volumes and page numbers may be missing. {reply.problem}
        </p>
      )}
      {incomplete.length > 0 && (
        <p className="problem">
          Episteme does not know the authors or the year of: {incomplete.join('; ')}. Add them
          yourself.
        </p>
      )}
      <p className="facts">
        Check each citation before you hand in your work. Family names of two words are often split
        in the wrong place{format === 'apa' && ', and this text has no italics'}.
      </p>
    </>
  )
}
