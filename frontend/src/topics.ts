/** What a comparison looks for. The names on the left must match TOPICS in the backend's compare.py. */
export const TOPICS = {
  techniques: { title: 'Methods and algorithms', one: 'method' },
  datasets: { title: 'Datasets and what was studied', one: 'dataset' },
  metrics: { title: 'How results were measured', one: 'measure' },
  regions: { title: 'Regions', one: 'region' },
  assumptions: { title: 'Assumptions', one: 'assumption' },
}

export type Topic = keyof typeof TOPICS
