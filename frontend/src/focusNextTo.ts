/**
 * Keeps the keyboard user's place in a list when an item is about to leave it. The focus goes to the
 * link of the next item, or of the one before. After the last item it goes to the page.
 */
export function focusNextTo(item: Element | null | undefined, link: string) {
  const now = document.activeElement
  // If the user has moved on to something else in the meantime, leave them there.
  if (!item || (now !== document.body && !item.contains(now))) return
  const neighbour = item.nextElementSibling ?? item.previousElementSibling
  const place = neighbour?.querySelector<HTMLElement>(link) ?? document.querySelector('main')
  place?.focus({ preventScroll: true })
}
