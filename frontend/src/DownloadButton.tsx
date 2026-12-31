import { useState } from 'react'
import { Problem } from './api.ts'
import type { FileContent } from './download/content.ts'
import { nameFile, saveFile } from './saveFile.ts'

const TYPES = {
  word: { name: 'Word', ending: 'docx', why: 'to change it or copy from it' },
  pdf: { name: 'PDF', ending: 'pdf', why: 'to read, print or send it' },
  excel: { name: 'Excel', ending: 'xlsx', why: 'the table, to sort and filter it' },
}
type FileType = keyof typeof TYPES

type Props = {
  /** What the file is about. It becomes the name of the file. */
  title: string
  describe: () => Promise<FileContent>
  /** Only a comparison has a table. */
  writeExcel?: () => Promise<Blob>
}

/** A button that shows the types of file to choose from. */
export function DownloadButton(props: Props) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <div className="download">
      <button
        type="button"
        className="small"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        Download
      </button>
      {isOpen && <DownloadChoices {...props} />}
    </div>
  )
}

/** Makes the file on the user's computer. No AI has a part in it. */
export function DownloadChoices({ title, describe, writeExcel }: Props) {
  const [isBusy, setIsBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState('')

  async function make(type: FileType): Promise<Blob> {
    if (type === 'excel') return writeExcel!()
    const content = await describe()
    // These are large, so the browser gets them only when somebody wants a file.
    if (type === 'pdf') return (await import('./download/pdf.ts')).writePdf(content)
    return (await import('./download/word.ts')).writeWord(content)
  }

  async function download(type: FileType) {
    if (isBusy) return
    setIsBusy(true)
    setProblem('')
    setMessage(`Making the ${TYPES[type].name} file…`)
    try {
      saveFile(`${nameFile(title)}.${TYPES[type].ending}`, await make(type))
      setMessage(`Your ${TYPES[type].name} file is ready. Look in your browser’s downloads.`)
    } catch (error) {
      setMessage('')
      if (error instanceof Problem) setProblem(error.message)
      else {
        console.error(error)
        setProblem('Episteme could not make this file. Try again, or choose another type.')
      }
    }
    setIsBusy(false)
  }

  const types = (Object.keys(TYPES) as FileType[]).filter((type) => type !== 'excel' || writeExcel)
  return (
    <div className="choices download-choices">
      {types.map((type) => (
        <p key={type}>
          <button
            type="button"
            className="small"
            // Not disabled, because a keyboard user would lose their place.
            aria-disabled={isBusy}
            aria-describedby={`why-${type}`}
            onClick={() => void download(type)}
          >
            {TYPES[type].name}
          </button>
          <span className="facts" id={`why-${type}`}>
            {TYPES[type].why}
          </span>
        </p>
      ))}
      <div className="facts" role="status">
        {message}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}
