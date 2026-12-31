import dejaVuBold from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url'
import dejaVu from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url'
import * as fontkit from 'fontkit'
import robotoItalic from 'pdfmake/fonts/Roboto/Roboto-Italic.ttf?url'
import robotoMedium from 'pdfmake/fonts/Roboto/Roboto-Medium.ttf?url'
import roboto from 'pdfmake/fonts/Roboto/Roboto-Regular.ttf?url'
import pdfMake from 'pdfmake/build/pdfmake'
import type { Content, ContentStack, ContentText, CustomTableLayout } from 'pdfmake/interfaces'
import { Problem } from '../api.ts'
import { clean, FOOT, holdTogether, type Block, type FileContent, type Piece } from './content.ts'
import { drawYears, PICTURE, tint } from './drawing.ts'
import { chooseFonts, findImpossible, type HasLetter } from './letters.ts'

const TEXT = '#1B2226'
const QUIET = '#566168'
const ACCENT = '#0B5C78'
const LINE = '#D8DEE2'
const RAISED = '#E6ECEF'
const TABLE_WIDTH = 742
const FIRST_COLUMN = 75
// The same two for the table with numbers, on a page that stands upright.
const NUMBERS_WIDTH = 495
const NAMES = 150
const WIDEST_NUMBER = 70

const FILES = {
  'Roboto-Regular.ttf': roboto,
  'Roboto-Medium.ttf': robotoMedium,
  'Roboto-Italic.ttf': robotoItalic,
  'DejaVuSans.ttf': dejaVu,
  'DejaVuSans-Bold.ttf': dejaVuBold,
}

const SIDE = 4.5
const GRID: CustomTableLayout = {
  hLineColor: () => LINE,
  vLineColor: () => LINE,
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
  paddingTop: () => 3,
  paddingBottom: () => 3,
  paddingLeft: () => SIDE,
  paddingRight: () => SIDE,
}

type Margins = [number, number, number, number]

const HEADINGS = {
  title: { fontSize: 19, color: TEXT, margin: [0, 0, 0, 6] },
  heading: { fontSize: 14, color: ACCENT, margin: [0, 16, 0, 5] },
  subheading: { fontSize: 12, color: TEXT, margin: [0, 11, 0, 4] },
} satisfies Record<string, { fontSize: number; color: string; margin: Margins }>

/**
 * Write a PDF. Unlike Word, a PDF brings its own letters, so it can only have those of our two fonts.
 * For any other letter this throws a Problem, because the PDF would show empty boxes.
 */
export async function writePdf(content: FileContent): Promise<Blob> {
  const fonts = Object.fromEntries(
    await Promise.all(
      Object.entries(FILES).map(async ([name, address]) => [name, await load(address)] as const),
    ),
  )
  const has: HasLetter[] = ['Roboto-Regular.ttf', 'DejaVuSans.ttf'].map((name) => {
    const font = fontkit.create(fonts[name] as Buffer)
    if (!('hasGlyphForCodePoint' in font)) throw new Error(`${name} is not one font.`)
    return (letter) => font.hasGlyphForCodePoint(letter)
  })
  const impossible = findImpossible(clean(JSON.stringify(content)), has)
  if (impossible.length > 0) {
    throw new Problem(
      'letters',
      `A PDF from Episteme cannot show some letters in this text, such as ${impossible.slice(0, 3).join(' ')}. Download it for Word instead.`,
    )
  }

  pdfMake.addVirtualFileSystem(
    Object.fromEntries(Object.entries(fonts).map(([name, font]) => [name, toBase64(font)])),
  )
  pdfMake.addFonts({
    Roboto: {
      normal: 'Roboto-Regular.ttf',
      bold: 'Roboto-Medium.ttf',
      italics: 'Roboto-Italic.ttf',
    },
    // Only single signs come from this font, so they stay upright in a quote.
    DejaVu: {
      normal: 'DejaVuSans.ttf',
      bold: 'DejaVuSans-Bold.ttf',
      italics: 'DejaVuSans.ttf',
    },
  })
  return pdfMake
    .createPdf({
      info: { title: clean(content.title), creator: 'Episteme' },
      pageSize: 'A4',
      pageMargins: [50, 50, 50, 50],
      defaultStyle: { font: 'Roboto', fontSize: 10.3, lineHeight: 1.18, color: TEXT },
      content: content.parts.flatMap((part, i) => writePart(part, i === 0, has[0])),
      footer: (page: number) => ({
        text: `${FOOT}  ·  Page ${page}`,
        fontSize: 8,
        color: QUIET,
        margin: [50, 14, 0, 0],
      }),
    })
    .getBlob()
}

async function load(address: string): Promise<Uint8Array> {
  const reply = await fetch(address)
  if (!reply.ok) throw new Error(`The font ${address} is missing.`)
  return new Uint8Array(await reply.arrayBuffer())
}

function toBase64(bytes: Uint8Array): string {
  let text = ''
  // All at once would be more arguments than a function can take.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

function writePart(
  { isWide, blocks }: FileContent['parts'][number],
  isFirst: boolean,
  isUsual: HasLetter,
): Content[] {
  const written: Content[] = []
  for (let i = 0; i < blocks.length; ) {
    // A heading at the foot of a page would have its text on the next one.
    let last = i
    while (staysWithNext(blocks[last]) && last + 1 < blocks.length && !isTable(blocks[last + 1])) {
      last += 1
    }
    const group = blocks.slice(i, last + 1).map((block) => writeBlock(block, isUsual))
    written.push(group.length === 1 ? group[0] : { stack: group, unbreakable: true })
    i = last + 1
  }
  if (isFirst) return written
  const start: ContentStack = {
    stack: [written[0]],
    pageBreak: 'before',
    pageOrientation: isWide ? 'landscape' : 'portrait',
  }
  return [start, ...written.slice(1)]
}

// It may be longer than a page, so it cannot stay in one piece.
const isTable = ({ kind }: Block) => kind === 'table' || kind === 'numbers'

const staysWithNext = (block: Block) =>
  block.kind === 'title' ||
  block.kind === 'heading' ||
  block.kind === 'subheading' ||
  ('staysWithNext' in block && block.staysWithNext === true)

function writeBlock(block: Block, isUsual: HasLetter): Content {
  const write = (pieces: Piece[], look: Look = {}) =>
    pieces.flatMap((piece) => writePiece(piece, isUsual, look))
  switch (block.kind) {
    case 'title':
    case 'heading':
    case 'subheading': {
      return { text: write([block]), bold: true, ...HEADINGS[block.kind] }
    }
    case 'text':
      return { text: write(block.pieces), margin: [0, 0, 0, 6] }
    case 'small':
      return { text: write(block.pieces), fontSize: 8.8, color: QUIET, margin: [0, 0, 0, 6] }
    case 'quote': {
      const words = write([{ text: `“${block.text}”  ` }], { fontSize: 9, italics: true })
      const from = block.from
        ? write([holdTogether(block.from)], { fontSize: 8.4, color: QUIET })
        : []
      // A table with one cell, because only a table can have an edge.
      return {
        unbreakable: true,
        margin: [8, 0, 0, 5],
        table: {
          widths: ['*'],
          body: [[{ text: [...words, ...from], margin: [8, 0, 0, 0] }]],
        },
        layout: {
          vLineWidth: (place) => (place === 0 ? 1.5 : 0),
          hLineWidth: () => 0,
          vLineColor: () => '#9FC3D1',
          paddingTop: () => 0,
          paddingBottom: () => 0,
          paddingLeft: () => 0,
          paddingRight: () => 0,
        },
      }
    }
    case 'table': {
      const width = (TABLE_WIDTH - FIRST_COLUMN) / block.head.length
      const named = (piece: Piece) => ({
        text: write([{ ...piece, isBold: true }]),
        fillColor: RAISED,
      })
      return {
        fontSize: 8,
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [FIRST_COLUMN, ...block.head.map(() => width)].map((one) => one - 2 * SIDE - 0.5),
          body: [
            [named({ text: '' }), ...block.head.map(named)],
            ...block.rows.map(({ name, cells }) => [
              named({ text: name }),
              ...cells.map((text) => ({ text: write([{ text }]) })),
            ]),
          ],
        },
        layout: GRID,
      }
    }
    case 'numbers': {
      const width = Math.min(WIDEST_NUMBER, (NUMBERS_WIDTH - NAMES) / block.head.length)
      const named = (text: string) => ({ text: write([{ text, isBold: true }]), fillColor: RAISED })
      return {
        fontSize: 9,
        margin: [0, 2, 0, 8],
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [NAMES, ...block.head.map(() => width)].map((one) => one - 2 * SIDE - 0.5),
          body: [
            ['', ...block.head].map(named),
            ...block.rows.map(({ name, cells }) => [
              named(name),
              ...cells.map(({ text, strength = 0 }) => ({
                text: write([{ text }]),
                fillColor: `#${tint(strength)}`,
              })),
            ]),
          ],
        },
        layout: GRID,
      }
    }
    case 'years':
      return { image: drawYears(block.years), width: PICTURE.width * 0.8, margin: [0, 2, 0, 6] }
  }
}

type Look = { fontSize?: number; color?: string; italics?: boolean }

/** The look belongs on each part, because pdfmake ignores the look of a text around other texts. */
function writePiece(
  { text, isBold, isQuiet, link }: Piece,
  isUsual: HasLetter,
  look: Look,
): ContentText[] {
  return chooseFonts(clean(text), isUsual).map((part) => ({
    text: part.text,
    ...look,
    ...(part.isUsual ? {} : { font: 'DejaVu' }),
    ...(isBold && { bold: true }),
    ...(isQuiet && { color: QUIET }),
    ...(link && { link, color: ACCENT, decoration: 'underline' as const }),
  }))
}
