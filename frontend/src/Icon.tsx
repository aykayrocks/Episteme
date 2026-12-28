export const CROSS = 'M5 5l14 14M19 5 5 19'
export const DOWN = 'M6 9l6 6 6-6'

export function Icon({ shape }: { shape: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={shape} />
    </svg>
  )
}
