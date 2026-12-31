import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test } from 'vitest'
import { useKeepFocus } from './useKeepFocus.ts'

afterEach(cleanup)

function Page() {
  const [isBusy, setIsBusy] = useState(false)
  useKeepFocus(isBusy)
  return (
    <>
      <button type="button" disabled={isBusy} onClick={() => setIsBusy(true)}>
        Save
      </button>
      <button type="button" onClick={() => setIsBusy(false)}>
        Finish
      </button>
    </>
  )
}

/** Press Save, then do what a real browser does when a button with the focus is turned off. */
function pressSave() {
  render(<Page />)
  const save = screen.getByRole('button', { name: 'Save' })
  save.focus()
  fireEvent.click(save)
  save.blur()
  return save
}

test('gives the focus back to the button when the work is done', () => {
  const save = pressSave()
  expect(document.activeElement).toBe(document.body)

  fireEvent.click(screen.getByRole('button', { name: 'Finish' }))

  expect(document.activeElement).toBe(save)
})

test('leaves the user alone if they have moved on', () => {
  pressSave()
  const finish = screen.getByRole('button', { name: 'Finish' })
  finish.focus()

  fireEvent.click(finish)

  expect(document.activeElement).toBe(finish)
})
