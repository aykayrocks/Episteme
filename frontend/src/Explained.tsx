import { useEffect, useRef, useState, type ReactNode } from 'react'

type Props = {
  /** Unique on the page. The control in it uses it as aria-describedby. */
  id: string
  /** What the "(?)" asks, for a screen reader. */
  question: string
  explanation: ReactNode
  children: ReactNode
}

/**
 * A choice that explains itself. The explanation opens for a mouse that points at the choice, and for
 * a keyboard that reaches it. A finger cannot point, so there is a "(?)" to tap.
 */
export function Explained({ id, question, explanation, children }: Props) {
  const [isOpen, setIsOpen] = useState(false)
  const place = useRef<HTMLDivElement>(null)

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
      className="explained"
      // A finger that taps also sends "enter" and "leave", which would close it at once.
      onPointerEnter={(event) => event.pointerType === 'mouse' && setIsOpen(true)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && setIsOpen(false)}
      onFocus={() => setIsOpen(true)}
      onBlur={() => setIsOpen(false)}
    >
      {children}
      <button
        type="button"
        className="about"
        aria-label={question}
        aria-describedby={id}
        onClick={() => setIsOpen(true)}
      >
        (?)
      </button>
      <div id={id} role="tooltip" className="explanation" hidden={!isOpen}>
        <p>{explanation}</p>
      </div>
    </div>
  )
}
