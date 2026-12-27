import { useState } from 'react'
import { wordPattern } from './words.ts'

export type Word = { word: string; meaning: string }

/** A text in which the first mention of each difficult word can be clicked to see its meaning. */
export function ExplainedText({ text, words }: { text: string; words: Word[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const known = new Map(
    words.filter(({ word }) => word.trim()).map((one) => [one.word.toLowerCase(), one]),
  )
  if (known.size === 0) return <p>{text}</p>

  const explained = new Set<string>()
  // Splitting on a pattern with one group puts the words themselves at the odd places.
  const pieces = text.split(wordPattern([...known.keys()])).map((piece, place) => {
    const name = piece.toLowerCase()
    if (place % 2 === 0 || explained.has(name)) return piece
    explained.add(name)
    return (
      <button
        key={place}
        type="button"
        className="term"
        aria-expanded={open === name}
        onClick={() => setOpen(open === name ? null : name)}
      >
        {piece}
      </button>
    )
  })
  const meaning = open === null ? undefined : known.get(open)
  return (
    <>
      <p>{pieces}</p>
      <div role="status">
        {meaning && (
          <p className="meaning">
            <strong>{meaning.word}</strong>: {meaning.meaning}
          </p>
        )}
      </div>
    </>
  )
}
