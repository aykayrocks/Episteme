import type { ReactNode } from 'react'
import type { SearchForm } from './api.ts'
import { Explained } from './Explained.tsx'

type By = SearchForm['by']

/** Choose how to search. Each choice explains itself when the user points at it. */
export function SearchBy({ value, onChoose }: { value: By; onChoose: (by: By) => void }) {
  return (
    <fieldset className="search-by">
      <legend>Search by</legend>
      <Choice name="Words" isChosen={value === 'words'} onChoose={() => onChoose('words')}>
        Finds papers that use the words you type.
        <span className="example">Example: sleep memory students</span>
      </Choice>
      <Choice name="Meaning" isChosen={value === 'meaning'} onChoose={() => onChoose('meaning')}>
        Finds papers about the same idea, even if they use other words.
        <span className="example">Example: does lack of sleep make students forget things?</span>
      </Choice>
    </fieldset>
  )
}

type ChoiceProps = {
  name: string
  isChosen: boolean
  onChoose: () => void
  children: ReactNode
}

function Choice({ name, isChosen, onChoose, children }: ChoiceProps) {
  const id = `about-${name.toLowerCase()}`
  return (
    <Explained id={id} question={`What does ${name} mean?`} explanation={children}>
      <label>
        <input
          type="radio"
          name="by"
          checked={isChosen}
          onChange={onChoose}
          aria-describedby={id}
        />
        {name}
      </label>
    </Explained>
  )
}
