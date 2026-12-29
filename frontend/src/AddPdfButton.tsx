import { useRef, type ChangeEvent } from 'react'
import { isVisitor, useAccount } from './account.ts'
import { goToSignIn } from './signIn.ts'

type Props = {
  name: string
  /** What a screen reader calls the box for a file. */
  fileLabel?: string
  className?: string
  disabled?: boolean
  onChoose: (pdf: File) => void
}

/** A button that lets the user pick one PDF from their device. */
export function AddPdfButton({
  name,
  fileLabel = 'PDF of this paper',
  className,
  disabled,
  onChoose,
}: Props) {
  const account = useAccount()
  const filePicker = useRef<HTMLInputElement>(null)

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (file) onChoose(file)
    // Without this, choosing the same file again would do nothing.
    event.target.value = ''
  }

  return (
    <>
      <input
        ref={filePicker}
        type="file"
        accept="application/pdf,.pdf"
        aria-label={fileLabel}
        hidden
        onChange={choose}
      />
      <button
        type="button"
        className={className}
        disabled={disabled}
        onClick={() => (isVisitor(account) ? goToSignIn() : filePicker.current?.click())}
      >
        {name}
      </button>
    </>
  )
}
