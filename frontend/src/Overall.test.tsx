import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import type { Comparison, ProfileReply, SharedItem } from './api.ts'
import { Overall } from './Overall.tsx'
import { findDifferent, findMissing, findSame } from './sayInWords.ts'

const item = (name: string, words: Record<number, string>): SharedItem => ({
  name,
  mentions: Object.entries(words).map(([id, one]) => ({
    paper_id: Number(id),
    words: one,
    quotes: [
      { text: 'Something else.', page: 1, section: 'methods' },
      { text: `Paper ${id} has ${one}.`, page: 2, section: 'methods' },
    ],
    is_exact: true,
  })),
})

const makeResult = (topics: Partial<Comparison['result']['topics']>): Comparison['result'] => ({
  papers: [1, 2, 3].map((id) => ({
    id,
    title: `Study ${id}`,
    source: 'pdf',
    field_ids: [17],
    has_pdf: true,
  })),
  topics: { techniques: [], datasets: [], metrics: [], regions: [], assumptions: [], ...topics } as Comparison['result']['topics'],
  model: 'gemini',
})

const none = new Map<number, ProfileReply | null>()
const texts = (findings: { text: string }[]) => findings.map((one) => one.text)

afterEach(cleanup)

test('says what all papers have, and what most have only if all have nothing', () => {
  const result = makeResult({
    techniques: [
      item('Analysis of Variance', { 1: 'analysis of variance (ANOVA)', 2: 'ANOVA', 3: 'ANOVA' }),
      item('Survey', { 1: 'survey', 2: 'survey' }),
    ],
    metrics: [item('Accuracy', { 2: 'accuracy', 3: 'accuracy' }), item('Recall', { 1: 'recall' })],
  })

  const same = findSame(result, none)
  expect(texts(same)).toEqual([
    'All 3 papers used Analysis of Variance (ANOVA).',
    '2 of the 3 papers judged their results by Accuracy.',
  ])
  // One quote for each paper, and it names the method.
  expect(same[0].proof.map((one) => one.quotes.map((quote) => quote.text))).toEqual([
    ['Paper 1 has analysis of variance (ANOVA).'],
    ['Paper 2 has ANOVA.'],
    ['Paper 3 has ANOVA.'],
  ])
})

test('calls something missing only when every paper is clear about it', () => {
  const regions = [item('India', { 1: 'India' }), item('Peru', { 2: 'Peru' })]
  const unclear = makeResult({ regions })
  expect(texts(findDifferent(unclear, none))).toEqual([
    'The data comes from 2 countries: India and Peru. For 1 paper, Episteme found no country.',
  ])
  expect(findMissing(unclear, none)).toEqual([])

  const clear = makeResult({ regions: [...regions, item('Chile', { 3: 'Chile' })] })
  expect(texts(findDifferent(clear, none))).toEqual([
    'Each paper has data from a different country: India, Peru and Chile.',
  ])
  expect(findMissing(clear, none)[0].text).toContain('None of the 3 papers used data from more than')

  // Paper 1 has data from two countries.
  const two = makeResult({
    regions: [item('India', { 1: 'India', 2: 'India', 3: 'India' }), item('Peru', { 1: 'Peru' })],
  })
  expect(findMissing(two, none)).toEqual([])
})

test('says it when no two papers share a method', () => {
  const alone = ['Survey', 'Interview', 'ANOVA'].map((name, place) => item(name, { [place + 1]: name }))
  const result = makeResult({ techniques: alone })
  expect(texts(findDifferent(result, none))).toEqual([
    'Episteme found no method that two of these papers share.',
  ])
})

test('shows the quotes behind a sentence, the meaning of its word and the authors’ own limits', () => {
  const answer = { state: 'found', text: 'The sample was small.', quotes: [] }
  const reply = {
    paper: { id: 1, title: 'Study 1', year: 2021, file_name: null },
    profile: {
      answers: { limitations: answer },
      words: [{ word: 'analysis of variances (ANOVA)', meaning: 'A test that compares averages.' }],
    },
  } as unknown as ProfileReply
  const result = makeResult({ techniques: [item('ANOVA', { 1: 'ANOVA', 2: 'ANOVA', 3: 'ANOVA' })] })
  render(<Overall result={result} profiles={new Map([[1, reply]])} />)

  const sentence = screen.getAllByText('ANOVA')[0].closest('details')!
  expect(sentence.querySelector('summary')!.textContent).toBe('All 3 papers used ANOVA.')
  expect(within(sentence).getByText(/compares averages/)).toBeTruthy()
  expect(within(sentence).getByText('Paper 3 has ANOVA.')).toBeTruthy()
  expect(screen.getByText('1 of the 3 papers says what its own study is missing:')).toBeTruthy()
  expect(screen.getByText('The sample was small.')).toBeTruthy()
})
