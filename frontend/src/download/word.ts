import {
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  LineRuleType,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IParagraphOptions,
} from 'docx'
import {
  clean,
  FOOT,
  holdTogether,
  type Block,
  type FileContent,
  type NumberCell,
  type Piece,
} from './content.ts'
import { drawYears, PICTURE, tint } from './drawing.ts'

// Word measures letters in half points, and everything else in twentieths of a point.
const TEXT = '1B2226'
const QUIET = '566168'
const ACCENT = '0B5C78'
const LINE = 'D8DEE2'
const RAISED = 'E6ECEF'
const PAGE = { width: 11906, height: 16838 } // A4
const TABLE_WIDTH = 15000
const FIRST_COLUMN = 1500
// The same two for the table with numbers, on a page that stands upright.
const NUMBERS_WIDTH = 9400
const NAMES = 3000
const WIDEST_NUMBER = 1400

const LEVELS = {
  title: HeadingLevel.TITLE,
  heading: HeadingLevel.HEADING_1,
  subheading: HeadingLevel.HEADING_2,
}

const styleHeading = (size: number, color: string, before: number, after: number) => ({
  run: { font: 'Calibri', size, bold: true, color },
  paragraph: { spacing: { before, after, line: 252, lineRule: LineRuleType.AUTO }, keepNext: true },
})

export function writeWord({ title, parts }: FileContent): Promise<Blob> {
  const file = new Document({
    title: clean(title),
    creator: 'Episteme',
    styles: {
      default: {
        document: {
          run: { font: 'Calibri', size: 22, color: TEXT },
          paragraph: { spacing: { line: 264, lineRule: LineRuleType.AUTO } },
        },
        title: styleHeading(38, TEXT, 0, 120),
        heading1: styleHeading(28, ACCENT, 320, 100),
        heading2: styleHeading(24, TEXT, 220, 80),
      },
    },
    sections: parts.map(({ isWide, blocks }) => ({
      properties: {
        page: {
          size: {
            ...PAGE,
            orientation: isWide ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
          },
          margin: isWide
            ? { top: 900, bottom: 850, left: 900, right: 900 }
            : { top: 1200, bottom: 1100, left: 1250, right: 1250 },
        },
      },
      footers: { default: writeFoot() },
      children: blocks.map((block, i) => writeBlock(block, isTable(blocks[i - 1]))),
    })),
  })
  return Packer.toBlob(file)
}

function writeFoot(): Footer {
  const look = { size: 17, color: QUIET }
  return new Footer({
    children: [
      new Paragraph({
        children: [
          new TextRun({ text: `${FOOT}  ·  Page `, ...look }),
          new TextRun({ children: [PageNumber.CURRENT], ...look }),
        ],
      }),
    ],
  })
}

const isTable = (block: Block | undefined) => block?.kind === 'table' || block?.kind === 'numbers'

function writeBlock(block: Block, isAfterTable: boolean): Paragraph | Table {
  switch (block.kind) {
    case 'title':
    case 'heading':
    case 'subheading':
      return new Paragraph({ heading: LEVELS[block.kind], children: [writePiece(block)] })
    case 'text':
    case 'small': {
      const look = block.kind === 'small' ? { size: 19, color: QUIET } : {}
      return new Paragraph({
        // A table in Word has no space of its own below it.
        spacing: { before: isAfterTable ? 120 : 0, after: 120 },
        keepNext: block.staysWithNext,
        children: block.pieces.map((piece) => writePiece(piece, look)),
      })
    }
    case 'quote':
      return new Paragraph({
        indent: { left: 360 },
        spacing: { after: 100 },
        border: { left: { style: BorderStyle.SINGLE, size: 12, color: '9FC3D1', space: 10 } },
        children: [
          // The words of the papers have their own letters, as on the page.
          new TextRun({
            text: `“${clean(block.text)}”  `,
            font: 'Georgia',
            size: 19,
            italics: true,
          }),
          ...(block.from
            ? [writePiece(holdTogether(block.from), { size: 18, color: QUIET })]
            : []),
        ],
      })
    case 'table': {
      const width = Math.floor((TABLE_WIDTH - FIRST_COLUMN) / block.head.length)
      return writeTable({
        widths: [FIRST_COLUMN, ...block.head.map(() => width)],
        size: 17,
        head: block.head,
        rows: block.rows.map(({ name, cells }) => ({ name, cells: cells.map((text) => ({ text })) })),
      })
    }
    case 'numbers': {
      const width = Math.floor((NUMBERS_WIDTH - NAMES) / block.head.length)
      return writeTable({
        widths: [NAMES, ...block.head.map(() => Math.min(width, WIDEST_NUMBER))],
        size: 19,
        head: block.head.map((text) => ({ text })),
        rows: block.rows,
      })
    }
    case 'years':
      return new Paragraph({
        spacing: { after: 60 },
        keepNext: true,
        children: [
          new ImageRun({
            type: 'png',
            data: drawYears(block.years),
            transformation: PICTURE,
            altText: {
              name: 'Papers for each year',
              title: 'Papers for each year',
              description: block.years.map(({ year, papers }) => `${year}: ${papers}`).join(', '),
            },
          }),
        ],
      })
  }
}

type Look = { size?: number; color?: string }

function writePiece({ text, isBold, isQuiet, link }: Piece, look: Look = {}) {
  const run = {
    text: clean(text),
    ...look,
    ...(isBold && { bold: true }),
    ...(isQuiet && { color: QUIET }),
  }
  if (!link) return new TextRun(run)
  return new ExternalHyperlink({
    link,
    children: [new TextRun({ ...run, color: ACCENT, underline: {} })],
  })
}

type Grid = {
  widths: number[]
  size: number
  head: Piece[]
  rows: { name: string; cells: NumberCell[] }[]
}

function writeTable({ widths, size, head, rows }: Grid): Table {
  const edge = { style: BorderStyle.SINGLE, size: 4, color: LINE }
  const cell = (pieces: Piece[], place: number, fill: string) =>
    new TableCell({
      width: { size: widths[place], type: WidthType.DXA },
      margins: { top: 60, bottom: 60, left: 90, right: 90 },
      borders: { top: edge, bottom: edge, left: edge, right: edge },
      shading: { type: ShadingType.CLEAR, fill },
      children: [paragraph({ children: pieces.map((piece) => writePiece(piece, { size })) })],
    })
  const paragraph = (options: IParagraphOptions) =>
    new Paragraph({ spacing: { line: 240, lineRule: LineRuleType.AUTO }, ...options })
  return new Table({
    width: { size: widths.reduce((sum, one) => sum + one), type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      new TableRow({
        // Word repeats this row on each page.
        tableHeader: true,
        children: [
          cell([], 0, RAISED),
          ...head.map((piece, i) => cell([{ ...piece, isBold: true }], i + 1, RAISED)),
        ],
      }),
      ...rows.map(
        ({ name, cells }) =>
          new TableRow({
            cantSplit: true,
            children: [
              cell([{ text: name, isBold: true }], 0, RAISED),
              ...cells.map(({ text, strength = 0 }, i) => cell([{ text }], i + 1, tint(strength))),
            ],
          }),
      ),
    ],
  })
}
