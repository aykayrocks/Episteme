import { useSyncExternalStore } from 'react'

const SECONDS = 4

let news = ''
let timer: ReturnType<typeof setTimeout> | undefined
const followers = new Set<() => void>()

function show(text: string) {
  news = text
  for (const follow of followers) follow()
}

/** Say in the corner of the page what has just happened, for a few seconds. */
export function tell(text: string) {
  show(text)
  clearTimeout(timer)
  timer = setTimeout(() => show(''), SECONDS * 1000)
}

function follow(onChange: () => void) {
  followers.add(onChange)
  return () => followers.delete(onChange)
}

export const useNews = () => useSyncExternalStore(follow, () => news)
