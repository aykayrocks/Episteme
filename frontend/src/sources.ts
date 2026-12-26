/**
 * Lists of papers that OpenAlex collects from. The names on the left must match Source in the
 * backend's openalex.py.
 */
export const SOURCES: Record<string, string> = {
  arxiv: 'arXiv',
  pubmed: 'PubMed',
  crossref: 'Crossref',
}

/** The boxes under "Show papers from". Every paper comes from OpenAlex, which has the others in it. */
export const ALL_SOURCES = ['openalex', ...Object.keys(SOURCES)]

/**
 * The lists that a paper must be in, or nothing if it can be in any. With OpenAlex ticked, that is
 * every paper, whatever else is ticked.
 */
export function neededSources(ticked: string[]): string[] {
  return ticked.includes('openalex') ? [] : ALL_SOURCES.filter((source) => ticked.includes(source))
}

/** Say where a paper is listed, such as "arXiv · Crossref". Empty if it is in none of these. */
export function nameSources(indexedIn: string[] | null): string {
  return Object.keys(SOURCES)
    .filter((source) => indexedIn?.includes(source))
    .map((source) => SOURCES[source])
    .join(' · ')
}
