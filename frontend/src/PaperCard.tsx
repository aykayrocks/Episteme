import { useAccount } from './account.ts'
import { useId, useState } from 'react'
import type { Paper } from './api.ts'
import { listAuthors } from './authors.ts'
import { useLibrary } from './library.ts'
import { PaperActions, type OpenPart } from './PaperActions.tsx'
import { PaperPick } from './PaperPick.tsx'
import { usePdfAddress } from './pdfAddress.ts'
import { ReadLabel } from './ReadLabel.tsx'
import { SaveButton } from './SaveButton.tsx'
import { nameSources } from './sources.ts'
import { TagLine } from './Tags.tsx'

type Props = {
  paper: Paper
  /** True in the paper's own window, which needs no link to itself. */
  isOpen?: boolean
  /** True where the user came to organise papers, so that nobody has to unfold the buttons. */
  showsActions?: boolean
  onRemoved?: () => void
}

export function PaperCard({ paper: given, isOpen, showsActions = !!isOpen, onRemoved }: Props) {
  const paper = useLibrary().withLatest(given)
  // A screen reader says the title after the name of each button: "Save, Clean air".
  const title = useId()
  const [open, setOpen] = useState<OpenPart>(null)
  const facts = [listAuthors(paper.authors), paper.year, paper.venue].filter(Boolean)
  const sources = nameSources(paper.indexed_in)

  const canChangeTags = showsActions && paper.is_saved
  const hasTagLine: boolean =
    canChangeTags && open !== 'tags' && (paper.tags.length > 0 || open === 'tag line')

  const actions = (
    <>
      <PaperLinks paper={paper} isOpen={isOpen} />
      <PaperActions
        paper={paper}
        titleId={title}
        isOpen={isOpen}
        open={open}
        setOpen={setOpen}
        hasTagLine={hasTagLine}
        onRemoved={onRemoved}
      />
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
        <ReadLabel paper={paper} />
        {facts.length > 0 && <p className="facts">{facts.join(' · ')}</p>}
        <p className="facts">
          {paper.cited_by_count !== null && (
            <span>
              Cited {paper.cited_by_count.toLocaleString('en')}{' '}
              {paper.cited_by_count === 1 ? 'time' : 'times'}
            </span>
          )}
          {sources && <span>Listed in {sources}</span>}
          {!isOpen && paper.has_profile && <span className="ready">Answers ready</span>}
        </p>
        <Abstract paper={paper} isOpen={isOpen} />
        <TagLine
          paper={paper}
          canChange={hasTagLine}
          isOpen={hasTagLine && open === 'tag line'}
          onToggle={() => setOpen(open === 'tag line' ? null : 'tag line')}
        />
        {/* In its own window, all notes stand below. */}
        {!isOpen && paper.notes.length > 0 && <p className="note">{paper.notes[0].text}</p>}
        {!isOpen && paper.notes.length > 1 && (
          <p className="facts">
            <a href={`#paper/${paper.id}`}>See all {paper.notes.length} notes</a>
          </p>
        )}
        {showsActions ? (
          actions
        ) : (
          <details className="more-actions">
            <summary>{paper.is_saved ? 'Organise, cite and more' : 'Cite and more'}</summary>
            {actions}
          </details>
        )}
      </div>
      {!isOpen && (
        <div className="paper-do">
          <a className="button" href={`#paper/${paper.id}`} aria-describedby={title}>
            Open paper
          </a>
          <SaveButton paper={paper} titleId={title} onRemoved={onRemoved} />
        </div>
      )}
    </article>
  )
}

/** In a list the abstract is folded, so that the next paper is not far away. */
function Abstract({ paper, isOpen }: { paper: Paper; isOpen?: boolean }) {
  if (!paper.abstract) {
    return (
      <p className="facts">
        <i>(No abstract provided in the study)</i>
      </p>
    )
  }
  const name = `Abstract${paper.abstract_from ? `, from ${paper.abstract_from}` : ''}`
  return isOpen ? (
    <div className="abstract">
      <h3>{name}</h3>
      <p>{paper.abstract}</p>
    </div>
  ) : (
    <details>
      <summary>{name}</summary>
      <p>{paper.abstract}</p>
    </details>
  )
}

/** Where to read the paper itself. */
function PaperLinks({ paper, isOpen }: { paper: Paper; isOpen?: boolean }) {
  const pdfAddress = usePdfAddress()
  const { is_online } = useAccount()
  return (
    <p className="facts">
      {paper.file_name && (
        <>
          {!is_online && (
            <PaperLink href={pdfAddress(paper.id)}>
              {paper.full_text === 'found' ? 'PDF that Episteme read' : 'Your PDF'}
            </PaperLink>
          )}
          <a href={`#text/${paper.id}`}>Text of the PDF</a>
        </>
      )}
      {paper.pdf_url && <PaperLink href={`#free-pdf/${paper.id}`}>Free PDF</PaperLink>}
      {!paper.pdf_url && paper.free_url && (
        <PaperLink href={paper.free_url}>Free copy on another website</PaperLink>
      )}
      {/* In the paper's own window, the title is this link. */}
      {!isOpen && paper.url && <PaperLink href={paper.url}>Link to the paper</PaperLink>}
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
