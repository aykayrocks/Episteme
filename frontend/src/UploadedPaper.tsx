import { useState, type FormEvent } from 'react'
import { useAccount } from './account.ts'
import { correctPdf, Problem, type UploadReply } from './api.ts'
import { PaperCard } from './PaperCard.tsx'

const NOT_FOUND = 'OpenAlex has no paper with exactly this title. Your title is saved.'

type Props = { upload: UploadReply; onChanged: (upload: UploadReply) => void }

export function UploadedPaper({ upload, onChanged }: Props) {
  const [isCorrecting, setIsCorrecting] = useState(false)
  const { is_online } = useAccount()

  if (!upload.recognised || isCorrecting) {
    return (
      <>
        <CorrectionForm
          upload={upload}
          onChanged={(reply) => {
            setIsCorrecting(false)
            onChanged(reply)
          }}
        />
        <PaperCard paper={upload.paper} />
      </>
    )
  }
  return (
    <>
      <p>{is_online ? 'Episteme keeps the text of your PDF, and not the file.' : 'Episteme keeps a copy of your PDF on this computer.'} It looks like this paper:</p>
      <PaperCard paper={upload.paper} />
      <button type="button" className="link" onClick={() => setIsCorrecting(true)}>
        Not the right paper?
      </button>
    </>
  )
}

function CorrectionForm({ upload, onChanged }: Props) {
  const { is_online } = useAccount()
  const [text, setText] = useState(upload.recognised ? '' : upload.paper.title)
  const [isSending, setIsSending] = useState(false)
  const [message, setMessage] = useState(upload.problem)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setIsSending(true)
    setMessage(null)
    try {
      const reply = await correctPdf(upload.paper.id, text)
      onChanged({ ...reply, problem: reply.recognised ? null : NOT_FOUND })
      if (!reply.recognised) setMessage(NOT_FOUND)
    } catch (error) {
      setMessage(error instanceof Problem ? error.message : 'Something went wrong.')
    } finally {
      setIsSending(false)
    }
  }

  return (
    <form className="panel" onSubmit={(event) => void submit(event)}>
      <h2>Which paper is this?</h2>
      <p>
        {!upload.recognised &&
          `${is_online ? 'Episteme keeps the text of your PDF' : 'Episteme keeps a copy of your PDF on this computer'}, but Episteme does not know which paper it is. `}
        Type its exact title, or paste a link to it. Only what you type here is sent to OpenAlex,
        never the PDF.
      </p>
      <div className="search-row">
        <input
          type="text"
          aria-label="Title or link"
          maxLength={2000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" disabled={isSending || !text.trim()}>
          Find paper
        </button>
      </div>
      {message && (
        <p className="problem" role="alert">
          {message}
        </p>
      )}
    </form>
  )
}
