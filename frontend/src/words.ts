/** Finds a whole word or term in a text, whatever its capitals. */
export function wordPattern(words: string[]): RegExp {
  const names = words
    .toSorted((a, b) => b.length - a.length) // "neural network" before "network"
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`(?<![\\p{L}\\p{N}])(${names.join('|')})(?![\\p{L}\\p{N}])`, 'giu')
}

export const hasWord = (text: string, word: string) =>
  word.trim() !== '' && wordPattern([word]).test(text)
