import type { ReactNode, Ref } from 'react'
import { Logo } from './Logo.tsx'
import { Shelves } from './Shelves.tsx'

const LINKS = {
  '#': { name: 'Home', icon: 'M3 11 12 3l9 8M5 9.5V21h14V9.5' },
  '#my-papers': { name: 'My papers', icon: 'M5 3h14v18l-7-5-7 5z' },
  '#settings': { name: 'Settings', icon: 'M4 7h9M19 7h1M4 17h1M11 17h9M13 4h6v6h-6zM5 14h6v6H5z' },
}

type Props = {
  /** The address of the open page. */
  page: string
  closer: Ref<HTMLButtonElement>
  onClose: () => void
  /** The user went somewhere. On a phone, the sidebar then gets out of the way. */
  onChosen: () => void
}

/** Home, what the user keeps, and the settings. */
export function Sidebar({ page, closer, onClose, onChosen }: Props) {
  const link = (address: keyof typeof LINKS): ReactNode => (
    <a
      className="place"
      href={address}
      aria-current={page === address ? 'page' : undefined}
      onClick={onChosen}
    >
      <Icon shape={LINKS[address].icon} />
      {LINKS[address].name}
    </a>
  )

  return (
    <nav className="sidebar" id="sidebar" aria-label="Main">
      <div className="sidebar-top">
        <a className="brand" href="#" aria-label="Episteme, home" onClick={onChosen}>
          <Logo />
        </a>
        <button ref={closer} type="button" aria-label="Close the sidebar" onClick={onClose}>
          <Icon shape="M5 5l14 14M19 5 5 19" />
        </button>
      </div>
      {link('#')}
      {link('#my-papers')}
      {page === '#my-papers' && <Shelves onChosen={onChosen} />}
      <div className="sidebar-bottom">{link('#settings')}</div>
    </nav>
  )
}

function Icon({ shape }: { shape: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={shape} />
    </svg>
  )
}
