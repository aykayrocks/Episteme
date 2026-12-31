/** A day as "Dec 28, 2026". */
export const dayOf = (moment: string) =>
  new Date(moment).toLocaleDateString('en', { dateStyle: 'medium' })
