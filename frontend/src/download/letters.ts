/** Whether a font has a letter, by the letter's number in Unicode. */
export type HasLetter = (letter: number) => boolean

// pdfmake cannot write from right to left, so these would come out backwards.
const FROM_THE_RIGHT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u

const isSpace = (letter: string) => /\s/.test(letter)

/** The letters that none of the fonts can show, each once. */
export function findImpossible(text: string, fonts: HasLetter[]): string[] {
  return [...new Set(text)].filter(
    (letter) =>
      !isSpace(letter) &&
      (FROM_THE_RIGHT.test(letter) || !fonts.some((has) => has(letter.codePointAt(0)!))),
  )
}

/** Cut a text into parts for the usual font and parts that need the other one. */
export function chooseFonts(text: string, isUsual: HasLetter) {
  const parts: { text: string; isUsual: boolean }[] = []
  // A letter and its accents must come from the same font, or the accent lands beside the letter.
  for (const { segment } of new Intl.Segmenter('en').segment(text)) {
    const fits = [...segment].every((one) => isSpace(one) || isUsual(one.codePointAt(0)!))
    const last = parts.at(-1)
    if (last?.isUsual === fits) last.text += segment
    else parts.push({ text: segment, isUsual: fits })
  }
  return parts
}
