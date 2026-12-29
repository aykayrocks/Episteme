import { useRef, useState, type ChangeEvent } from 'react'
import { isVisitor, useAccount } from './account.ts'
import { Problem } from './api.ts'
import { pickFromDrive, type ChosenPdf } from './pdfs.ts'
import { Popup } from './Popup.tsx'
import { driveAddress, goToSignIn, leaveForGoogle } from './signIn.ts'

type Props = {
  name: string
  /** What a screen reader calls the box for a file. */
  fileLabel?: string
  className?: string
  disabled?: boolean
  onChoose: (pdf: ChosenPdf) => void
}

/**
 * A button that lets the user pick one PDF. On their own computer it opens the computer's files. On
 * the website, they can also pick one from their Google Drive, which is where all PDFs are kept.
 */
export function AddPdfButton({
  name,
  fileLabel = 'PDF of this paper',
  className,
  disabled,
  onChoose,
}: Props) {
  const account = useAccount()
  const button = useRef<HTMLButtonElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [isPicking, setIsPicking] = useState(false)
  const [problem, setProblem] = useState('')

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (file) onChoose(file)
    // Without this, choosing the same file again would do nothing.
    event.target.value = ''
  }

  function press() {
    setProblem('')
    if (!account.is_online) filePicker.current?.click()
    else if (isVisitor(account)) goToSignIn()
    else setIsOpen(!isOpen)
  }

  function close(isByUser: boolean) {
    setIsOpen(false)
    if (isByUser) button.current?.focus()
  }

  async function pick() {
    // Google's window cannot lie on top of our box.
    close(true)
    setIsPicking(true)
    try {
      const picked = await pickFromDrive()
      if (picked) onChoose(picked)
    } catch (error) {
      setProblem(error instanceof Problem ? error.message : 'Something went wrong.')
    }
    setIsPicking(false)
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
        ref={button}
        type="button"
        className={className}
        disabled={disabled || isPicking}
        aria-haspopup={account.is_online ? 'dialog' : undefined}
        aria-expanded={account.is_online ? isOpen : undefined}
        onClick={press}
      >
        {name}
      </button>
      {isOpen && (
        <Popup opener={button} title="Add a PDF" onClose={close}>
          {account.has_drive ? (
            <div className="pdf-places">
              <button type="button" className="pick-row" onClick={() => void pick()}>
                From your Google Drive
              </button>
              <button
                type="button"
                className="pick-row"
                onClick={() => {
                  close(true)
                  filePicker.current?.click()
                }}
              >
                From this device
              </button>
              <p className="facts">
                A PDF from this device goes into the “Episteme” folder in your Google Drive.
              </p>
            </div>
          ) : (
            <ConnectDrive />
          )}
        </Popup>
      )}
      {problem && (
        <span className="problem" role="alert">
          {problem}
        </span>
      )}
    </>
  )
}

/** Says why a PDF needs Google Drive, to someone who said no to it. */
export function ConnectDrive() {
  return (
    <div className="pdf-places">
      <p>
        Your PDFs stay in your own Google Drive, and yours is not connected. Episteme can open only
        the files that you pick, and the ones it puts there itself.
      </p>
      <a className="button primary" href={driveAddress()} onClick={() => leaveForGoogle('drive')}>
        Connect Google Drive
      </a>
    </div>
  )
}
