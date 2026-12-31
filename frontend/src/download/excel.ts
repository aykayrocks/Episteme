import writeExcelFile, { type SheetData } from 'write-excel-file/browser'
import type { Comparison } from '../api.ts'
import { listAuthors } from '../authors.ts'
import { COMPARED_PARTS } from '../profileParts.ts'
import { TOPICS, type Topic } from '../topics.ts'
import type { Profiles } from '../useProfiles.ts'
import { answerOf, explainComparison, listColumns, type Column } from './comparisonFile.ts'
import { addressOf, clean } from './content.ts'

const PARTS = Object.entries(COMPARED_PARTS)

/** A comparison as an Excel file with one row for each paper, and its quotes on another sheet. */
export async function writeExcel(result: Comparison['result'], profiles: Profiles): Promise<Blob> {
  const columns = listColumns(result, profiles)
  return writeExcelFile([
    {
      sheet: 'Side by side',
      data: listPapers(columns),
      columns: widths(34, 26, 8, 30, ...PARTS.map(() => 42)),
      stickyRowsCount: 1,
      stickyColumnsCount: 1,
    },
    {
      sheet: 'Quotes',
      data: listQuotes(columns),
      columns: widths(40, 26, 90, 8, 38),
      stickyRowsCount: 1,
    },
    {
      sheet: 'What they share',
      data: listShared(result, columns),
      columns: widths(30, 38, 22, 80),
      stickyRowsCount: 1,
    },
    {
      sheet: 'About this file',
      data: explainComparison(result).map((text) => [cell(text)]),
      columns: widths(100),
    },
  ]).toBlob()
}

function listPapers(columns: Column[]): SheetData {
  return [
    head('Paper', 'Authors', 'Year', 'Link', ...PARTS.map(([, title]) => title)),
    ...columns.map((one) => [
      cell(one.title, true),
      cell(listAuthors(one.paper?.authors ?? [])),
      cell(one.paper?.year),
      cell(one.paper && addressOf(one.paper)),
      ...PARTS.map(([part]) => cell(answerOf(one, part))),
    ]),
  ]
}

function listQuotes(columns: Column[]): SheetData {
  return [
    head('Paper', 'About', 'Quote', 'Page', 'Link'),
    ...columns.flatMap(({ title, paper, profile }) =>
      PARTS.flatMap(([part, name]) =>
        (profile?.answers[part].quotes ?? []).map((quote) => [
          cell(title),
          cell(name),
          { ...cell(quote.text), fontStyle: 'italic' as const },
          cell(quote.page),
          cell(paper && addressOf(paper)),
        ]),
      ),
    ),
  ]
}

function listShared({ papers, topics }: Comparison['result'], columns: Column[]): SheetData {
  const names = new Map(columns.map(({ id, name }) => [id, name]))
  return [
    head('Kind', 'Name', `How many of the ${papers.length} papers analysed`, 'Which papers'),
    ...(Object.keys(TOPICS) as Topic[]).flatMap((topic) =>
      topics[topic].map(({ name, mentions }) => {
        const ids = [...new Set(mentions.map((mention) => mention.paper_id))]
        return [
          cell(TOPICS[topic].title),
          cell(name, true),
          cell(ids.length),
          cell(ids.map((id) => names.get(id)).join('; ')),
        ]
      }),
    ),
  ]
}

const widths = (...all: number[]) => all.map((width) => ({ width }))

const head = (...names: string[]) =>
  names.map((name) => ({ ...cell(name, true), backgroundColor: '#E6ECEF', textColor: '#0B5C78' }))

/** The type is always given, so that Excel never takes a text that starts with = for a formula. */
function cell(value: string | number | null | undefined, isBold = false) {
  const look = {
    fontFamily: 'Calibri',
    fontSize: 11,
    fontWeight: isBold ? ('bold' as const) : undefined,
    align: 'left' as const,
    alignVertical: 'top' as const,
    wrap: true,
  }
  return typeof value === 'number'
    ? { ...look, value, type: Number }
    : { ...look, value: clean(value ?? '') || undefined, type: String }
}
