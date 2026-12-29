import { useSyncExternalStore } from 'react'

// The question that is open now, and what to do with the user's answer.
let answer: ((hasKey: boolean) => void) | null = null
let asking: Promise<boolean> | null = null
const followers = new Set<() => void>()
const tellAll = () => followers.forEach((follow) => follow())

/**
 * Ask for an OpenAlex key, because the free searches of today are used up. True if there is a key
 * now, so the search can go on. Several searches at once get one question.
 */
export function askForSearchKey(): Promise<boolean> {
  asking ??= new Promise((done) => {
    answer = done
    tellAll()
  })
  return asking
}

export function answerSearchKey(hasKey: boolean) {
  const done = answer
  answer = null
  asking = null
  tellAll()
  done?.(hasKey)
}

function follow(onChange: () => void) {
  followers.add(onChange)
  return () => followers.delete(onChange)
}

/** True while a search waits for the answer. */
export const useNeedsSearchKey = () => useSyncExternalStore(follow, () => answer !== null)
