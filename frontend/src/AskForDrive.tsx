import { useEffect, useRef, useState } from 'react'
import { useAccount } from './account.ts'
import { driveAddress, forgetTrip, isBackFromGoogle, leaveForGoogle } from './signIn.ts'

/** Google's page has a box for Drive that is easy to miss. So ask again, right after signing in. */
export function AskForDrive() {
  const { is_signed_in, has_drive } = useAccount()
  const [isBack, setIsBack] = useState(isBackFromGoogle)
  const box = useRef<HTMLDialogElement>(null)
  const isAsking = isBack && is_signed_in && !has_drive

  useEffect(() => {
    if (is_signed_in) forgetTrip()
  }, [is_signed_in])

  useEffect(() => {
    // It lies on top of everything, also of an open paper, and only it can be used.
    if (isAsking && !box.current?.open) box.current?.showModal()
  }, [isAsking])

  if (!isAsking) return null
  return (
    <dialog
      ref={box}
      className="card ask"
      aria-labelledby="ask-drive"
      onClose={() => setIsBack(false)}
    >
      <h2 id="ask-drive" className="handwritten">
        Connect your Google Drive?
      </h2>
      <p>
        You are signed in, but your Google Drive is not connected. Episteme needs it to keep your PDFs.
        Everything else works without it.
      </p>
      <p>
        On Google’s next page, <strong>tick the box for Google Drive</strong>. Episteme can open only the
        files that you pick, and the ones it puts there itself.
      </p>
      <a className="button primary" href={driveAddress()} onClick={leaveForGoogle}>
        Connect Google Drive
      </a>
      <button type="button" onClick={() => box.current?.close()}>
        Not now
      </button>
      <p className="facts">You can also do this later in Settings.</p>
    </dialog>
  )
}
