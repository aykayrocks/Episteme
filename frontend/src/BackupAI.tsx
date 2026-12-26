import { useEffect, useState } from 'react'
import { forgetKey, isKeySaved } from './api.ts'
import { KeyForm } from './KeyForm.tsx'

/** Offers Groq as a helper for when Gemini is slow, or says that it is on. */
export function BackupAI() {
  const [isOn, setIsOn] = useState<boolean | null>(null)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    let isOpen = true
    // Without an answer the page works as before, so there is nothing to tell the user.
    isKeySaved('groq').then(
      (saved) => isOpen && setIsOn(saved),
      () => undefined,
    )
    return () => {
      isOpen = false
    }
  }, [])

  function turnOff() {
    setProblem('')
    forgetKey('groq').then(
      ({ saved }) => setIsOn(saved),
      () => setProblem('Episteme could not remove the key. Try again.'),
    )
  }

  if (isOn === null) return null
  if (!isOn) {
    return (
      <details>
        <summary>Optional: let Groq help when Gemini is slow</summary>
        <KeyForm service="groq" onSaved={() => setIsOn(true)} />
      </details>
    )
  }
  return (
    <>
      <p className="facts">
        Groq helps when Gemini is slow or refuses. Short texts, such as an abstract, then go to Groq
        too.{' '}
        <button type="button" className="link" onClick={turnOff}>
          Remove the Groq key
        </button>
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}
