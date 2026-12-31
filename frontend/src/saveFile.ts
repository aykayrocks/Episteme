/** Let the browser save a file in the user's downloads. */
export function saveFile(name: string, file: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  // The browser needs a moment to start the download.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

const LONGEST_NAME = 80

/** A name that Windows, macOS and Linux all accept, without the ending. */
export function nameFile(title: string): string {
  const name = title
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const short = [...name].slice(0, LONGEST_NAME).join('')
  return `Episteme - ${short.replace(/[. ]+$/, '') || 'download'}`
}
