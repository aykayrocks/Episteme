import { useSyncExternalStore } from 'react'

/** Light or dark. "device" follows the setting of the computer. */
export type Look = 'device' | 'light' | 'dark'

const NAME = 'episteme-look'
const followers = new Set<() => void>()

function read(): Look {
  try {
    const saved = localStorage.getItem(NAME)
    return saved === 'light' || saved === 'dark' ? saved : 'device'
  } catch {
    // Some browsers do not let a page keep anything.
    return 'device'
  }
}

let look = read()

/** The colours in index.css follow this attribute. */
function show() {
  if (look === 'device') delete document.documentElement.dataset.look
  else document.documentElement.dataset.look = look
}
show()

export function setLook(wanted: Look) {
  look = wanted
  try {
    localStorage.setItem(NAME, wanted)
  } catch {
    // It still works until the page closes.
  }
  show()
  for (const follow of followers) follow()
}

function follow(onChange: () => void) {
  followers.add(onChange)
  return () => followers.delete(onChange)
}

export const useLook = () => useSyncExternalStore(follow, () => look)
