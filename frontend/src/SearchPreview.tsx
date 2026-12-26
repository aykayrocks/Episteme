// Counted by hand from five real papers about fake news.
const COLUMNS = ['English', 'Chinese', 'Not stated']
const ROWS: [string, (number | '?' | 'gap?' | '')[]][] = [
  ['Words only', [4, 1, '']],
  ['AI’s reasons', [1, 1, '']],
  ['How it spreads', ['?', 'gap?', 1]],
]

/** Shows a newcomer what the four steps lead to. */
export function SearchPreview() {
  return (
    <section className="preview" aria-labelledby="preview">
      <h2 id="preview">This is what you get</h2>
      <table>
        <thead>
          <tr>
            <td />
            {COLUMNS.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([name, boxes]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {boxes.map((box, place) => (
                <td
                  key={COLUMNS[place]}
                  className={`box ${typeof box === 'number' ? 'papers' : box === 'gap?' ? 'open' : 'nothing'}`}
                  style={{ '--strength': typeof box === 'number' ? box / 5 : 0 } as object}
                >
                  {box}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="facts">
        Each number is how many papers did that. An empty box may be a gap. This example is from five
        real papers about fake news.
      </p>
    </section>
  )
}
