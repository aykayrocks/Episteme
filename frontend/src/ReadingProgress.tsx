import type { Paper, ReadingStatus } from './api.ts'

type Props = {
  paper: Paper
  isBusy: boolean
  onChange: (status: ReadingStatus | null, page: number | null) => void
}

/** Whether the user plans to read a paper, is reading it or has finished it. */
export function ReadingProgress({ paper, isBusy, onChange }: Props) {
  const { reading_status: status, reading_page: page } = paper

  function changePage(input: HTMLInputElement) {
    const next = input.value ? Number(input.value) : null
    if (!input.checkValidity()) input.value = String(page ?? '')
    else if (next !== page) onChange(status, next)
  }

  return (
    <div className="reading">
      <label>
        Reading
        <select
          value={status ?? ''}
          disabled={isBusy}
          onChange={(event) => onChange((event.target.value || null) as ReadingStatus | null, page)}
        >
          <option value="">Not planned</option>
          <option value="to_read">To read</option>
          <option value="reading">Reading now</option>
          <option value="finished">Finished</option>
        </select>
      </label>
      {status === 'reading' && (
        <label>
          I am on page
          {/* It is saved when the user leaves the field or presses Enter, not at every digit. */}
          <input
            key={page}
            type="number"
            min={1}
            max={99999}
            defaultValue={page ?? ''}
            disabled={isBusy}
            onBlur={(event) => changePage(event.currentTarget)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
        </label>
      )}
    </div>
  )
}
