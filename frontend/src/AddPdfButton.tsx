import { useRef, type ChangeEvent } from 'react'

type Props = { name: string; className?: string; onChoose: (file: File) => void }

/** A button that lets the user pick one PDF. The browser's own file box cannot be styled. */
export function AddPdfButton({ name, className, onChoose }: Props) {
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
        aria-label="PDF of this paper"
        hidden
        onChange={choose}
      />
      <button type="button" className={className} onClick={() => filePicker.current?.click()}>
        {name}
      </button>
    </>
  )
}
