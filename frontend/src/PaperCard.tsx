import { useId } from 'react'
import type { Paper } from './api.ts'
import { useLibrary } from './library.ts'
import { PaperActions } from './PaperActions.tsx'
import { nameSources } from './sources.ts'

const SHOWN_AUTHORS = 3

type Props = {
  paper: Paper
  /** True on the paper's own page, which needs no link to itself. */
  isOpen?: boolean
  onRemoved?: () => void
}

export function PaperCard({ paper: given, isOpen, onRemoved }: Props) {
  const paper = useLibrary().withLatest(given)
  // A screen reader says the title after the name of each button: "Save, Clean air".
  const title = useId()
  const facts = [listAuthors(paper.authors), paper.year, paper.venue].filter(Boolean)
  const sources = nameSources(paper.indexed_in)

  return (
    <article>
      <h2 id={title}>{paper.url ? <PaperLink href={paper.url}>{paper.title}</PaperLink> : paper.title}</h2>
      {paper.is_retracted && (
        <p className="problem">Retracted: this paper was withdrawn. Do not rely on it.</p>
      )}
      {facts.length > 0 && <p className="facts">{facts.join(' · ')}</p>}
      {sources && <p className="facts">Listed in {sources}</p>}
      {paper.abstract ? (
        <details>
          <summary>Abstract{paper.abstract_from && `, from ${paper.abstract_from}`}</summary>
          <p>{paper.abstract}</p>
        </details>
      ) : (
        <p className="facts">No abstract available.</p>
      )}
      <p className="facts">
        {!isOpen && (
          <a href={`#paper/${paper.id}`} aria-describedby={title}>
            {paper.has_profile ? 'Open profile' : 'Understand it'}
          </a>
        )}
        {paper.cited_by_count !== null && (
          <span>
            Cited {paper.cited_by_count.toLocaleString('en')}{' '}
            {paper.cited_by_count === 1 ? 'time' : 'times'}
          </span>
        )}
        {paper.file_name && (
          <>
            <PaperLink href={`/api/uploads/${paper.id}/pdf`}>
              {paper.full_text === 'found' ? 'PDF that Episteme read' : 'Your PDF'}
            </PaperLink>
            <a href={`#text/${paper.id}`}>Text of the PDF</a>
          </>
        )}
        {paper.pdf_url && <PaperLink href={`#free-pdf/${paper.id}`}>Free PDF</PaperLink>}
      </p>
      {paper.tags.length > 0 && <p className="facts">Tags: {paper.tags.join(', ')}</p>}
      {paper.note && <p className="note">{paper.note}</p>}
      <PaperActions paper={paper} titleId={title} onRemoved={onRemoved} />
    </article>
  )
}

function PaperLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}

function listAuthors(authors: string[]): string {
  if (authors.length <= SHOWN_AUTHORS) return authors.join(', ')
  return `${authors.slice(0, SHOWN_AUTHORS).join(', ')} and ${authors.length - SHOWN_AUTHORS} more`
}
