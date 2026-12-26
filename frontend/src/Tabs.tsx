type Props<Name extends string> = {
  /** What the choice is about, for a screen reader. */
  label: string
  names: Record<Name, string>
  value: Name
  onChoose: (name: Name) => void
}

/** Buttons side by side, of which one is chosen. */
export function Tabs<Name extends string>({ label, names, value, onChoose }: Props<Name>) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {(Object.keys(names) as Name[]).map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={name === value}
          onClick={() => onChoose(name)}
        >
          {names[name]}
        </button>
      ))}
    </div>
  )
}
