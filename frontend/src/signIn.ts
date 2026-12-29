import type { SearchForm } from './api.ts'

const SEARCH = 'episteme-search'
const TRIP = 'episteme-at-google'
/** Somebody who only wants to connect Drive is not asked about anything else. */
type Trip = 'sign_in' | 'drive'
const SIGN_IN = /^#sign-(in|up)/

// Where the user was before the page about signing in, and what they had searched for.
let before = '#'
let lastSearch: SearchForm | null = null

/**
 * Open the page about signing in, and remember where the user was. Someone who wanted to save
 * something is probably new here, so they first read what an account is.
 */
export function goToSignIn(page: '#sign-in' | '#sign-up' = '#sign-up') {
  if (!SIGN_IN.test(window.location.hash)) before = window.location.hash || '#'
  window.location.hash = page
}

/** Leaves the page for Google, which then sends the user back to the same place. */
export const googleAddress = () => `/api/sign-in?back=${encodeURIComponent(before)}`

/** Goes to Google to connect Drive, and then back to where the user is now. */
export const driveAddress = () =>
  `/api/sign-in?to=connect_drive&back=${encodeURIComponent(window.location.hash || '#')}`

export function noteSearch(form: SearchForm) {
  lastSearch = form
}

/** Going to Google closes our page. So the browser keeps the last search until the user is back. */
export function leaveForGoogle(trip: Trip = 'sign_in') {
  try {
    sessionStorage.setItem(TRIP, trip)
    if (lastSearch) sessionStorage.setItem(SEARCH, JSON.stringify(lastSearch))
  } catch {
    // Some browsers do not let a page keep anything. Then the user searches again.
  }
}

/** Why the user went to Google, if they are just back. */
export function readTrip(): Trip | null {
  try {
    return sessionStorage.getItem(TRIP) as Trip | null
  } catch {
    return null
  }
}

export function forgetTrip() {
  try {
    sessionStorage.removeItem(TRIP)
  } catch {
    // Then there was nothing to forget.
  }
}

export function takeSearch(): SearchForm | null {
  try {
    const kept = sessionStorage.getItem(SEARCH)
    sessionStorage.removeItem(SEARCH)
    return kept ? (JSON.parse(kept) as SearchForm) : null
  } catch {
    return null
  }
}

/** Open a page of Episteme from the start, so that nothing of the last user stays in it. */
export function startAgain(place: string) {
  window.history.replaceState(null, '', place)
  window.location.reload()
}
