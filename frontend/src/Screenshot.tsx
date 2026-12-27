// Pictures of the real pages: dark and light, for a wide window and for a phone.
const PICTURES = import.meta.glob<string>('./screenshots/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})

export type ScreenshotName = 'paper' | 'papers' | 'table' | 'gaps' | 'mine'

/** A picture of Episteme that floats over a neon light. It is dark when the page is dark. */
export function Screenshot({ name, alt }: { name: ScreenshotName; alt: string }) {
  const find = (look: string, size: string) => PICTURES[`./screenshots/${name}-${look}-${size}.webp`]
  return (
    <div className="floating">
      {['dark', 'light'].map((look) => (
        <picture key={look} className={`on-${look}`}>
          <source media="(max-width: 40rem)" srcSet={find(look, 'phone')} />
          <img src={find(look, 'wide')} alt={alt} loading="lazy" />
        </picture>
      ))}
    </div>
  )
}
