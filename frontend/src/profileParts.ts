/** The titles of a profile's parts, in order. The names on the left must match PARTS in the backend's profile.py. */
export const PART_TITLES = {
  research_question: 'Research question',
  objective: 'Objective',
  methodology: 'Methodology',
  dataset: 'Dataset',
  techniques: 'Techniques and algorithms',
  evaluation: 'Evaluation',
  findings: 'Findings',
  limitations: 'Limitations',
  future_work: 'Future work',
  region: 'Region',
  assumptions: 'Assumptions',
}

/** The rows of a comparison, in the order in which they help most. */
export const COMPARED_PARTS = {
  findings: 'What they found',
  research_question: 'What they wanted to know',
  methodology: 'How they did it',
  dataset: 'Data',
  objective: 'What they aimed for',
  techniques: 'Methods and tools',
  evaluation: 'How they judged their results',
  limitations: 'What their study is missing',
  future_work: 'What to study next',
  region: 'Where the data comes from',
  assumptions: 'What they assumed',
} satisfies Record<keyof typeof PART_TITLES, string>

/** What the AI read, as the end of a sentence. */
export const READ_FROM = {
  pdf: 'the PDF',
  text: 'the full text in PubMed Central',
  abstract: 'the abstract only',
}
