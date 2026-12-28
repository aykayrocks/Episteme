import type { ReactNode, Ref } from 'react'
import { isVisitor, useAccount } from './account.ts'
import { CROSS, Icon } from './Icon.tsx'
import { choose } from './libraryChoices.ts'
import { Logo } from './Logo.tsx'
import { Shelves } from './Shelves.tsx'
import { goToSignIn } from './signIn.ts'

const PERSON = 'M8 3h8v8H8zM3 21v-6h18v6'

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
  const account = useAccount()
  const link = (address: keyof typeof LINKS): ReactNode => (
    <a
      className="place"
      href={address}
      aria-current={page === address ? 'page' : undefined}
      onClick={() => {
        if (address === '#my-papers') choose({ view: 'all' })
        onChosen()
      }}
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
          <Icon shape={CROSS} />
        </button>
      </div>
      {link('#')}
      {link('#my-papers')}
      {page === '#my-papers' && !isVisitor(account) && <Shelves onChosen={onChosen} />}
      <div className="sidebar-bottom">
        {link('#settings')}
        {account.is_signed_in && (
          <a className="place person" href="#settings" title={account.email} onClick={onChosen}>
            <Icon shape={PERSON} />
            <span>{account.name}</span>
          </a>
        )}
        {isVisitor(account) && (
          <button
            type="button"
            className="place"
            aria-current={page === '#sign-in' ? 'page' : undefined}
            onClick={() => {
              goToSignIn('#sign-in')
              onChosen()
            }}
          >
            <Icon shape={PERSON} />
            Sign in
          </button>
        )}
      </div>
    </nav>
  )
}
