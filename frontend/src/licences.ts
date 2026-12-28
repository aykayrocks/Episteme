/** One licence text, and everything that uses it. */
export type Notice = { names: string[]; licence: string; text: string }

export type Licences = { own: string; fonts: Notice[]; code: Notice[] }
