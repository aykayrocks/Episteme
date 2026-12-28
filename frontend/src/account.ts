import { useSyncExternalStore } from 'react'
import { getAccount, type Account } from './api.ts'

// Until we know better, Episteme runs on the user's own computer, where nobody signs in.
const LAPTOP: Account = {
  is_online: false,
  is_signed_in: false,
  name: '',
  email: '',
  has_drive: false,
  contact: '',
  tries_left: 0,
}

let account = LAPTOP
const followers = new Set<() => void>()

/** Ask who is signed in. If there is no answer, all stays as it was. */
export async function loadAccount() {
  const found = await getAccount().catch(() => null)
  // On a laptop nothing changes, so the page does not have to be drawn again.
  if (!found || (!found.is_online && !account.is_online)) return
  account = found
  for (const follow of followers) follow()
}

function follow(onChange: () => void) {
  followers.add(onChange)
  return () => followers.delete(onChange)
}

export const readAccount = () => account

export const useAccount = () => useSyncExternalStore(follow, readAccount)

/** True for someone on the website who has not signed in. They can search and tick papers. */
export const isVisitor = ({ is_online, is_signed_in }: Account) => is_online && !is_signed_in
