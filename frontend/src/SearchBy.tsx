import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { SearchForm } from './api.ts'

type By = SearchForm['by']

/** Choose how to search. Each choice explains itself when the user points at it. */
export function SearchBy({ value, onChoose }: { value: By; onChoose: (by: By) => void }) {
  return (
    <fieldset className="search-by">
      <legend>Search by</legend>
      <Choice name="Words" isChosen={value === 'words'} onChoose={() => onChoose('words')}>
        Finds papers that use the words you type.
        <span className="example">Example: sleep memory students</span>
      </Choice>
      <Choice name="Meaning" isChosen={value === 'meaning'} onChoose={() => onChoose('meaning')}>
        Finds papers about the same idea, even if they use other words.
        <span className="example">Example: does lack of sleep make students forget things?</span>
      </Choice>
    </fieldset>
  )
}

type ChoiceProps = {
  name: string
  isChosen: boolean
  onChoose: () => void
  children: ReactNode
}

/**
 * One choice. Its explanation opens for a mouse that points at it, and for a keyboard that reaches it.
 * A finger cannot point, so there is a "?" to tap.
 */
function Choice({ name, isChosen, onChoose, children }: ChoiceProps) {
  const [isOpen, setIsOpen] = useState(false)
  const place = useRef<HTMLDivElement>(null)
  const id = `about-${name.toLowerCase()}`

  // Touching the page anywhere else, or pressing Escape, closes the explanation.
  useEffect(() => {
    if (!isOpen) return
    function touch(event: PointerEvent) {
      if (!place.current?.contains(event.target as Node)) setIsOpen(false)
    }
    function press(event: KeyboardEvent) {
      if (event.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('pointerdown', touch)
    document.addEventListener('keydown', press)
    return () => {
      document.removeEventListener('pointerdown', touch)
      document.removeEventListener('keydown', press)
    }
  }, [isOpen])

  return (
    <div
      ref={place}
      className="search-choice"
      // A finger that taps also sends "enter" and "leave", which would close it at once.
      onPointerEnter={(event) => event.pointerType === 'mouse' && setIsOpen(true)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && setIsOpen(false)}
      onFocus={() => setIsOpen(true)}
      onBlur={() => setIsOpen(false)}
    >
      <label>
        <input
          type="radio"
          name="by"
          checked={isChosen}
          onChange={onChoose}
          aria-describedby={id}
        />
        {name}
      </label>
      <button
        type="button"
        className="about"
        aria-label={`What does ${name} mean?`}
        aria-describedby={id}
        onClick={() => setIsOpen(true)}
      >
        ?
      </button>
      <div id={id} role="tooltip" className="explanation" hidden={!isOpen}>
        <p>{children}</p>
      </div>
    </div>
  )
}
