import { useEffect, useState } from 'react'
import type { Licences, Notice } from './licences.ts'

/** The notices of the code and fonts by other people that every visitor receives. */
export function LicencesPage() {
  const [licences, setLicences] = useState<Licences | null>(null)
  const [hasFailed, setHasFailed] = useState(false)

  useEffect(() => {
    let isOpen = true
    // The texts are long, so the browser gets them only when somebody opens this page.
    import('virtual:licences').then(
      (file) => isOpen && setLicences(file.default),
      () => isOpen && setHasFailed(true),
    )
    return () => {
      isOpen = false
    }
  }, [])

  return (
    <div className="licences">
      <h2 className="page-title handwritten">Open-source licences</h2>
      <p>
        Episteme is free and open source. It is made with code and fonts that other people share for
        free. Thank you to all of them. Click a name to read its licence.
      </p>
      {hasFailed && (
        <p className="problem" role="alert">
          The licences did not load. Reload the page to try again.
        </p>
      )}
      {licences && (
        <>
          <Group title="Episteme" notices={[{ names: ['Episteme'], licence: 'MIT', text: licences.own }]} />
          <Group title="Fonts" notices={licences.fonts} />
          <Group title="Code" notices={licences.code} />
        </>
      )}
    </div>
  )
}

function Group({ title, notices }: { title: string; notices: Notice[] }) {
  return (
    <section>
      <h3>{title}</h3>
      {notices.map(({ names, licence, text }) => (
        <details key={names[0]}>
          <summary>
            {names.join(', ')} <span className="facts">{licence}</span>
          </summary>
          <pre>{text}</pre>
        </details>
      ))}
    </section>
  )
}
