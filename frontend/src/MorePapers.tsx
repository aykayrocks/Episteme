import { useEffect, useState } from 'react'
import { isKeySaved, type Paper } from './api.ts'
import { KeyForm } from './KeyForm.tsx'

type Props = { papers: Paper[]; onSaved: () => void }

/** Offers the OpenAlex key when it could give the user the full text of more papers. */
export function MorePapers({ papers, onSaved }: Props) {
  // null means that we do not know yet. Then we do not ask for anything.
  const [hasKey, setHasKey] = useState<boolean | null>(null)

  useEffect(() => {
    isKeySaved('openalex').then(setHasKey, () => undefined)
  }, [])

  const isUseful = papers.some(({ full_text }) => full_text === 'online' || full_text === 'refused')
  if (hasKey !== false || !isUseful) return null
  return (
    <details>
      <summary>Get more papers in full with a free OpenAlex key</summary>
      <p>
        Some websites do not let programs download their free papers. OpenAlex keeps copies of many
        of them, and gives about 100 a day to people with a free key.
      </p>
      <KeyForm
        service="openalex"
        onSaved={() => {
          setHasKey(true)
          onSaved()
        }}
      />
    </details>
  )
}
