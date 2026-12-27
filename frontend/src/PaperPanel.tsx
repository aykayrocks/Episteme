import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import { CROSS, Icon } from './Icon.tsx'
import { PaperPage } from './PaperPage.tsx'

type Props = {
  paperId: number
  /** The address of the page below, where the user came from. */
  closeTo: string
}

/** One paper, in a window over the page that the user came from. */
export function PaperPanel({ paperId, closeTo }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const close = () => window.location.assign(closeTo)

  // Go into the panel, and return to the same place when it closes.
  useEffect(() => {
    const before = document.activeElement
    panel.current?.focus({ preventScroll: true })
    document.documentElement.classList.add('has-panel')
    return () => {
      document.documentElement.classList.remove('has-panel')
      // The page below can be used again only after React has drawn it.
      setTimeout(() => {
        if (before instanceof HTMLElement && document.activeElement === document.body) {
          before.focus({ preventScroll: true })
        }
      })
    }
  }, [])

  function press(event: KeyboardEvent) {
    if (event.key === 'Escape') close()
  }

  function click(event: MouseEvent) {
    // Only a click beside the window, not one inside it.
    if (event.target === event.currentTarget) close()
  }

  return (
    <div className="shade" onClick={click} onKeyDown={press}>
      <div ref={panel} className="side-panel" role="dialog" aria-modal="true" aria-label="One paper" tabIndex={-1}>
        <a className="button close" href={closeTo} aria-label="Close">
          <Icon shape={CROSS} />
        </a>
        <PaperPage paperId={paperId} />
      </div>
    </div>
  )
}
