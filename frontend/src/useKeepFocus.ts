import { useEffect, useRef } from 'react'

/**
 * Keeps the keyboard user's place while the page is busy.
 *
 * We turn buttons off while the backend works, so that nobody presses them twice. But a browser
 * takes the focus away from a button that is turned off. Without this, someone who uses a keyboard
 * or a screen reader would lose the button after every press.
 */
export function useKeepFocus(isBusy: boolean) {
  const before = useRef<Element | null>(null)
  // React has not changed the page yet at this moment, so the button still has the focus.
  if (isBusy) before.current ??= document.activeElement

  useEffect(() => {
    if (isBusy) return
    const last = before.current
    before.current = null
    // If the user has moved on to something else in the meantime, leave them there.
    if (last instanceof HTMLElement && document.activeElement === document.body) {
      last.focus({ preventScroll: true })
    }
  }, [isBusy])
}
