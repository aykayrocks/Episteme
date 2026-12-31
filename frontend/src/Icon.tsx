export const CROSS = 'M5 5l14 14M19 5 5 19'
export const MENU = 'M4 7h16M4 12h16M4 17h16'
export const DOWN = 'M6 9l6 6 6-6'

export function Icon({ shape }: { shape: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={shape} />
    </svg>
  )
}
