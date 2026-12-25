import { groupByField, nameField } from './fields.ts'

type Props = { papers: Parameters<typeof groupByField>[0] }

/** Warns when papers come from different fields. It never stops the user. */
export function FieldWarning({ papers }: Props) {
  const groups = groupByField(papers)
  if (groups.length < 2) return null
  return (
    <section className="panel warning" aria-labelledby="fields">
      <h2 id="fields">These papers are from different fields</h2>
      <p>
        They may have little in common, and one word can mean different things in two fields. You
        can still compare them, but be careful with what you conclude.
      </p>
      <ul>
        {groups.map(({ field, titles }) => (
          <li key={field}>
            <strong>{nameField(field)}:</strong>{' '}
            {titles.length > 3 ? `${titles.length} papers` : titles.join('; ')}
          </li>
        ))}
      </ul>
      <p className="facts">The fields come from OpenAlex, which can be wrong about a paper.</p>
    </section>
  )
}
