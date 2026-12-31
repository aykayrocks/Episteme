import type { Paper, ReadingStatus } from './api.ts'

type Props = {
  paper: Paper
  isBusy: boolean
  onChange: (status: ReadingStatus | null) => void
}

/** Whether the user wants to read a paper, is reading it, or has finished it. */
export function ReadingProgress({ paper, isBusy, onChange }: Props) {
  return (
    <div className="reading">
      <label>
        Reading
        <select
          value={paper.reading_status ?? ''}
          disabled={isBusy}
          onChange={(event) => onChange((event.target.value || null) as ReadingStatus | null)}
        >
          <option value="">Not planned</option>
          <option value="to_read">To read</option>
          <option value="reading">Reading now</option>
          <option value="finished">Finished</option>
        </select>
      </label>
    </div>
  )
}
