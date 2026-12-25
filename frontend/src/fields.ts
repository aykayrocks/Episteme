// OpenAlex's own fields, with its numbers.
export const FIELDS: [string, string][] = [
  ['11', 'Agriculture and biology'],
  ['12', 'Arts and humanities'],
  ['13', 'Biochemistry, genetics and molecular biology'],
  ['14', 'Business and management'],
  ['15', 'Chemical engineering'],
  ['16', 'Chemistry'],
  ['17', 'Computer science'],
  ['18', 'Decision sciences'],
  ['35', 'Dentistry'],
  ['19', 'Earth and planetary sciences'],
  ['20', 'Economics and finance'],
  ['21', 'Energy'],
  ['22', 'Engineering'],
  ['23', 'Environmental science'],
  ['36', 'Health professions'],
  ['24', 'Immunology and microbiology'],
  ['25', 'Materials science'],
  ['26', 'Mathematics'],
  ['27', 'Medicine'],
  ['28', 'Neuroscience'],
  ['29', 'Nursing'],
  ['30', 'Pharmacology and toxicology'],
  ['31', 'Physics and astronomy'],
  ['32', 'Psychology'],
  ['33', 'Social sciences'],
  ['34', 'Veterinary science'],
]

export const nameField = (id: number) =>
  FIELDS.find(([number]) => number === String(id))?.[1] ?? 'Another field'

/** field_ids has the main field first. It is null or empty if OpenAlex does not know it. */
type WithFields = { title: string; field_ids: number[] | null }

/**
 * Sort papers by field. One group means that they belong together.
 *
 * Research often crosses fields, and OpenAlex gives a paper up to three of them. So a paper stays in
 * the biggest group if any of its fields fits there. Otherwise it counts for its main field.
 */
export function groupByField(papers: WithFields[]): { field: number; titles: string[] }[] {
  const known = papers.flatMap(({ title, field_ids }) =>
    field_ids?.length ? [{ title, fields: field_ids }] : [],
  )
  const sizes = new Map<number, number>()
  for (const field of known.flatMap((paper) => paper.fields)) {
    sizes.set(field, (sizes.get(field) ?? 0) + 1)
  }
  const biggest = [...sizes].toSorted((a, b) => b[1] - a[1])[0]?.[0]
  const groups = new Map<number, string[]>()
  for (const { title, fields } of known) {
    const field = biggest !== undefined && fields.includes(biggest) ? biggest : fields[0]
    groups.set(field, [...(groups.get(field) ?? []), title])
  }
  return [...groups]
    .map(([field, titles]) => ({ field, titles }))
    .toSorted((a, b) => b.titles.length - a.titles.length)
}
