/**
 * Lists of papers that OpenAlex collects from. The names on the left must match Source in the
 * backend's openalex.py.
 */
export const SOURCES: Record<string, string> = {
  arxiv: 'arXiv',
  pubmed: 'PubMed',
  crossref: 'Crossref',
}

/** Say where a paper is listed, such as "arXiv · Crossref". Empty if it is in none of these. */
export function nameSources(indexedIn: string[] | null): string {
  return Object.keys(SOURCES)
    .filter((source) => indexedIn?.includes(source))
    .map((source) => SOURCES[source])
    .join(' · ')
}
