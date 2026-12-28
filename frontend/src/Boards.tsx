import { useRef, useState } from 'react'
import type { Paper } from './api.ts'
import { useLibrary } from './library.ts'
import { choose } from './libraryChoices.ts'
import { NewListForm } from './NewListForm.tsx'
import { Popup } from './Popup.tsx'

// How many titles a tile shows.
const TITLES = 3

/** The user's lists as tiles, each with the newest papers in it. */
export function Boards({ papers }: { papers: Paper[] }) {
  const { collections, reload } = useLibrary()
  const [isMaking, setIsMaking] = useState(false)
  const maker = useRef<HTMLButtonElement>(null)

  return (
    <section aria-label="Your lists">
      <ul className="boards">
        {collections.map(({ id, name }) => {
          const inside = papers.filter((paper) => paper.collection_ids.includes(id))
          return (
            <li key={id}>
              <button type="button" className="board" onClick={() => choose({ view: id })}>
                <span className="board-in">
                  {inside.slice(0, TITLES).map((paper) => (
                    <span key={paper.id}>{paper.title}</span>
                  ))}
                  {inside.length === 0 && <span>No papers yet</span>}
                </span>
                <strong className="handwritten">{name}</strong>
                <small>{inside.length === 1 ? '1 paper' : `${inside.length} papers`}</small>
              </button>
            </li>
          )
        })}
        <li>
          <button
            ref={maker}
            type="button"
            className="board board-new"
            aria-haspopup="dialog"
            aria-expanded={isMaking}
            onClick={() => setIsMaking(!isMaking)}
          >
            + Create list
          </button>
          {isMaking && (
            <Popup
              opener={maker}
              title="Create a list"
              onClose={(isByUser) => {
                setIsMaking(false)
                if (isByUser) maker.current?.focus()
              }}
            >
              <NewListForm
                onMade={async (list) => {
                  await reload()
                  choose({ view: list.id })
                }}
              />
            </Popup>
          )}
        </li>
      </ul>
    </section>
  )
}
