import type { Citations, Comparison, Paper, PaperText, ProfileReply, TrendReport } from '../src/api.ts'
import recorded from './samples.json'

export type Licence = 'CC BY' | 'CC0'

/** What is always true of a paper. Everything else about it depends on what the visitor does. */
export type SamplePaper = Pick<
  Paper,
  | 'id'
  | 'doi'
  | 'title'
  | 'authors'
  | 'year'
  | 'venue'
  | 'abstract'
  | 'url'
  | 'pdf_url'
  | 'cited_by_count'
  | 'is_retracted'
  | 'field_ids'
  | 'indexed_in'
  | 'abstract_from'
> & {
  openalex_id: string
  licence: Licence
  citations: Record<'apa' | 'ris' | 'bibtex', Citations['text']>
}

type Samples = {
  papers: SamplePaper[]
  profiles: Record<
    string,
    { file_name: string } & Pick<ProfileReply, 'questions'> & {
        profile: NonNullable<ProfileReply['profile']>
      }
  >
  comparison: Comparison
  topics: Record<string, number[]>
  references: Record<string, number[]>
}

/** Made by backend/demo/record.py, which runs the real Episteme. Do not edit the JSON by hand. */
export const samples = recorded as unknown as Samples

/** The text of the PDFs is large, so the browser gets it only when somebody opens it. */
export async function loadTexts(): Promise<Record<string, PaperText>> {
  return (await import('./texts.json')).default as unknown as Record<string, PaperText>
}

type Trends = {
  report: TrendReport
  // Papers that are not samples, but that the report quotes a sentence from.
  sources: (Pick<Paper, 'title' | 'authors' | 'year' | 'venue' | 'url'> & { licence: Licence })[]
}

export async function loadTrends(): Promise<Trends> {
  return (await import('./trends.json')).default as unknown as Trends
}
