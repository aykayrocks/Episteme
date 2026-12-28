const NAME = 'episteme-last-list'

/** The ID of the list that the user saved a paper to last. It comes first in the picker. */
export function readLastList(): number | null {
  try {
    return Number(localStorage.getItem(NAME)) || null
  } catch {
    // Some browsers do not let a page keep anything.
    return null
  }
}

export function rememberLastList(id: number) {
  try {
    localStorage.setItem(NAME, String(id))
  } catch {
    // The lists then stay in alphabetical order.
  }
}
