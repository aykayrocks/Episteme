// From a real comparison of five papers about air pollution, which is also in the demo.
const EXAMPLE = [
  ['The same', 'All 5 papers used the same kind of data: measurements from air quality stations.'],
  [
    'Different',
    'Each paper has data from a different country: South Korea, Peru, Malaysia, India and North Macedonia.',
  ],
  [
    'Missing',
    'None of the 5 papers used data from more than one country, so none shows whether its results hold somewhere else.',
  ],
]

/** Shows a newcomer what the four steps lead to. */
export function SearchPreview() {
  return (
    <section className="preview" aria-labelledby="preview">
      <h2 id="preview">This is what you get</h2>
      <dl>
        {EXAMPLE.map(([name, text]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <p className="facts">
        This example is from five real papers about air pollution. In Episteme, a click shows the
        papers’ own words.
      </p>
    </section>
  )
}
