import type { Year } from './content.ts'

// The colours are the same in Word and in a PDF, because the paper is always white.
const TEXT = '#1B2226'
const QUIET = '#566168'
const ACCENT = [0x0b, 0x5c, 0x78]
const PALER = 0.4
// More than this, and black text on the colour would be hard to read.
const STRONGEST = 0.45

/** The accent colour mixed with white, without the # that only a PDF wants. */
export const tint = (strength: number) => mix(strength * STRONGEST)

const mix = (part: number) =>
  ACCENT.map((full) => Math.round(255 + (full - 255) * part))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()

export const PICTURE = { width: 600, height: 220 }
// A printer shows much finer points than a screen.
const SHARPNESS = 3
const FOOT = 26
const HEAD = 24

/** The papers of each year as a picture, in the way that YearChart shows them on the page. */
export function drawYears(years: Year[]): string {
  const { width, height } = PICTURE
  const canvas = document.createElement('canvas')
  canvas.width = width * SHARPNESS
  canvas.height = height * SHARPNESS
  const pen = canvas.getContext('2d')
  if (!pen) throw new Error('This browser cannot draw a picture.')
  pen.scale(SHARPNESS, SHARPNESS)
  pen.fillStyle = '#ffffff'
  pen.fillRect(0, 0, width, height)
  pen.font = '13px Calibri, Carlito, Roboto, Arial, sans-serif'
  pen.textAlign = 'center'

  const most = Math.max(1, ...years.map((one) => one.papers))
  const step = width / years.length
  const last = years.length - 1
  // Numbers above 20 or 30 columns would run into each other.
  const isNarrow = years.length > 10
  years.forEach(({ year, papers }, place) => {
    const middle = (place + 0.5) * step
    const tall = (papers / most) * (height - FOOT - HEAD)
    const top = height - FOOT - tall
    pen.fillStyle = `#${mix(place === last ? PALER : 1)}`
    pen.fillRect(middle - step * 0.34, top, step * 0.68, tall)
    pen.fillStyle = TEXT
    if (!isNarrow || papers === most) pen.fillText(papers.toLocaleString('en'), middle, top - 6)
    pen.fillStyle = QUIET
    if (!isNarrow || (last - place) % 5 === 0) pen.fillText(String(year), middle, height - 8)
  })
  return canvas.toDataURL('image/png')
}
