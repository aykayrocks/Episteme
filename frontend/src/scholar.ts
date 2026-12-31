/** A search for a paper on Google Scholar, which knows more copies than OpenAlex. */
export const scholarLink = (title: string) =>
  `https://scholar.google.com/scholar?${new URLSearchParams({ q: title })}`
