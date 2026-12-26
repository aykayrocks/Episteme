import { useId } from 'react'
import type { Paper } from './api.ts'
import { useLibrary } from './library.ts'
import { PaperActions } from './PaperActions.tsx'
import { PaperPick } from './PaperPick.tsx'
import { nameSources } from './sources.ts'

const SHOWN_AUTHORS = 3

type Props = {
  paper: Paper
  /** True in the paper's own panel, which needs no link to itself. */
  isOpen?: boolean
  /** True where the user came to organise papers, so that nobody has to unfold the buttons. */
  showsActions?: boolean
  onRemoved?: () => void
}

export function PaperCard({ paper: given, isOpen, showsActions = isOpen, onRemoved }: Props) {
  const paper = useLibrary().withLatest(given)
  // A screen reader says the title after the name of each button: "Save, Clean air".
  const title = useId()
  const facts = [listAuthors(paper.authors), paper.year, paper.venue].filter(Boolean)
  const sources = nameSources(paper.indexed_in)

  const actions = (
    <>
      <PaperLinks paper={paper} isOpen={isOpen} />
      <PaperActions paper={paper} titleId={title} canCompare={isOpen} onRemoved={onRemoved} />
    </>
  )
  return (
    <article className={isOpen ? undefined : 'paper'}>
      {!isOpen && <PaperPick paper={paper} titleId={title} />}
      <div className="paper-text">
        <h2 id={title}>
          {!isOpen ? (
            <a href={`#paper/${paper.id}`}>{paper.title}</a>
          ) : paper.url ? (
            <PaperLink href={paper.url}>{paper.title}</PaperLink>
          ) : (
            paper.title
          )}
        </h2>
        {paper.is_retracted && (
          <p className="problem">Retracted: this paper was withdrawn. Do not rely on it.</p>
        )}
        {facts.length > 0 && <p className="facts">{facts.join(' · ')}</p>}
        <p className="facts">
          {paper.cited_by_count !== null && (
            <span>
              Cited {paper.cited_by_count.toLocaleString('en')}{' '}
              {paper.cited_by_count === 1 ? 'time' : 'times'}
            </span>
          )}
          {sources && <span>Listed in {sources}</span>}
        </p>
        {paper.abstract ? (
          <details>
            <summary>Abstract{paper.abstract_from && `, from ${paper.abstract_from}`}</summary>
            <p>{paper.abstract}</p>
          </details>
        ) : (
          <p className="facts">No abstract available.</p>
        )}
        {paper.tags.length > 0 && <p className="facts">Tags: {paper.tags.join(', ')}</p>}
        {paper.note && <p className="note">{paper.note}</p>}
        {showsActions ? (
          actions
        ) : (
          <details className="more-actions">
            <summary>{paper.is_saved ? 'Saved. Organise, cite and more' : 'Save, cite and more'}</summary>
            {actions}
          </details>
        )}
      </div>
      {!isOpen && (
        <a className="button" href={`#paper/${paper.id}`} aria-describedby={title}>
          {paper.has_profile ? 'Open profile' : 'Understand it'}
        </a>
      )}
    </article>
  )
}

/** Where to read the paper itself. */
function PaperLinks({ paper, isOpen }: { paper: Paper; isOpen?: boolean }) {
  return (
    <p className="facts">
      {paper.file_name && (
        <>
          <PaperLink href={`/api/uploads/${paper.id}/pdf`}>
            {paper.full_text === 'found' ? 'PDF that Episteme read' : 'Your PDF'}
          </PaperLink>
          <a href={`#text/${paper.id}`}>Text of the PDF</a>
        </>
      )}
      {paper.pdf_url && <PaperLink href={`#free-pdf/${paper.id}`}>Free PDF</PaperLink>}
      {/* In the paper's own panel, the title is this link. */}
      {!isOpen && paper.url && <PaperLink href={paper.url}>Website of the paper</PaperLink>}
    </p>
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
