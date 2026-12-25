// What a PlaceFilter's places are called, one and several, and the few
// words its state reads as.

export interface PlaceWords {
  one: string
  many: string
}

export const COUNTRY_WORDS: PlaceWords = { one: 'country', many: 'countries' }
export const STATE_WORDS: PlaceWords = { one: 'state', many: 'states' }

/** The places chosen: "all countries", "3 countries", "1 state". None
 * chosen means all. */
export function placesPhrase(words: PlaceWords, chosen: number, total: number): string {
  if (chosen === 0 || chosen === total) return `all ${words.many}`
  return `${chosen} ${chosen === 1 ? words.one : words.many}`
}

/** The trigger's state, under its visible label: "All countries",
 * "3 countries", "1 country". */
export function placeTriggerText(words: PlaceWords, chosen: number, total: number): string {
  const phrase = placesPhrase(words, chosen, total)
  return phrase.charAt(0).toUpperCase() + phrase.slice(1)
}
