import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { CROSS, Icon } from './Icon.tsx'

type Props = {
  /** The button that opened it. The box stays beside it. */
  opener: RefObject<HTMLElement | null>
  title: string
  /** `isByUser` is false if the user went on with something else, which then keeps the focus. */
  onClose: (isByUser: boolean) => void
  children: ReactNode
}

const GAP = 8

/** A small box beside a button. On a phone it lies at the bottom of the screen (see index.css). */
export function Popup({ opener, title, onClose, children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useLayoutEffect(() => {
    const popup = box.current!
    // Puts it on top of everything, also of an open paper. Old browsers cannot do this.
    if ('showPopover' in popup) {
      popup.popover = 'manual'
      popup.showPopover()
    }

    function place() {
      const button = opener.current?.getBoundingClientRect()
      if (!button) return
      const { offsetWidth: width, offsetHeight: height } = popup
      const { innerWidth, innerHeight } = window
      // It starts at the left edge of the button, or ends at the right edge if that has no room.
      const left = button.left + width + GAP > innerWidth ? button.right - width : button.left
      popup.style.left = `${Math.max(GAP, left)}px`
      const fitsBelow = button.bottom + GAP + height < innerHeight || button.top < height + GAP
      popup.style.top = fitsBelow ? `${button.bottom + GAP}px` : 'auto'
      popup.style.bottom = fitsBelow ? 'auto' : `${innerHeight - button.top + GAP}px`
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [opener])

  // When the box shows something else, the button that did it is gone, and the focus with it.
  useEffect(() => {
    const popup = box.current!
    if (popup.contains(document.activeElement)) return
    const first = '.pick-row, form input, .popup-end button'
    popup.querySelector<HTMLElement>(first)?.focus({ preventScroll: true })
  }, [title])

  useEffect(() => {
    function press({ target }: Event) {
      const isInside = [box, opener].some((one) => one.current?.contains(target as Node))
      if (!isInside) close.current(false)
    }
    const leave = () => close.current(false)
    document.addEventListener('pointerdown', press, true)
    window.addEventListener('hashchange', leave)
    return () => {
      document.removeEventListener('pointerdown', press, true)
      window.removeEventListener('hashchange', leave)
    }
  }, [opener])

  function press(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    // The window around the paper would close as well.
    event.stopPropagation()
    onClose(true)
  }

  return (
    <div
      ref={box}
      className="popup"
      role="dialog"
      aria-label={title}
      onKeyDown={press}
    >
      <div className="popup-top">
        <strong>{title}</strong>
        <button type="button" className="close" aria-label="Close" onClick={() => onClose(true)}>
          <Icon shape={CROSS} />
        </button>
      </div>
      {children}
    </div>
  )
}
