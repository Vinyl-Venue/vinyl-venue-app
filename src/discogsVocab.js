// Common values from the Discogs LP analysis set (56,101 pressings). Used as built-in
// suggestions in the album form and the header search, so the usual answers are one tap away.
// Anything else can still be typed.

export const VOCAB_COUNTRIES = ["US", "UK", "Germany", "France", "Italy", "Canada", "Europe", "Japan", "Netherlands", "Spain", "Australia", "USSR", "Brazil", "Greece", "Belgium", "New Zealand", "Sweden", "Mexico", "Argentina", "Venezuela", "Colombia", "South Africa", "Portugal", "Czechoslovakia"]
export const VOCAB_LABELS = ["Atlantic", "Columbia", "Polydor", "CBS", "Capitol Records", "Мелодия", "Decca", "Philips", "RCA Victor", "Epic", "Not On Label", "Mercury", "EMI", "London Records", "Warner Bros. Records", "RCA", "Harvest", "MCA Records", "Elektra", "Parlophone", "A&M Records", "Deutsche Grammophon", "United Artists Records", "Virgin", "Odeon"]
export const VOCAB_GENRES = ["Rock", "Electronic", "Jazz", "Classical", "World", "Pop", "R&B / Soul", "Hip Hop", "Country", "Reggae", "Folk", "Soundtrack", "Blues", "Funk"]
export const VOCAB_FORMATS = ["LP", "12\"", "2xLP", "3xLP", "2x12\"", "4xLP", "5xLP", "3x12\"", "6xLP", "4x12\"", "EP", "8xLP"]
export const VOCAB_COLOURS = ["Red", "White", "Clear", "Blue", "Yellow", "Green", "Orange", "Pink", "Gold", "Purple", "Silver", "Black", "Red Translucent", "Blue Translucent"]
export const VOCAB_DATA_QUALITY = ["Needs Vote", "Correct", "Complete and Correct", "Needs Minor Changes", "Needs Major Changes", "Entirely Incorrect"]

// Merges the built-in list with what is already on the user's shelf (shelf values first), no repeats.
export function withVocab(own = [], vocab = []) {
  const seen = new Set()
  const out = []
  for (const v of [...own, ...vocab]) {
    const k = String(v || '').trim().toLowerCase()
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(String(v).trim())
  }
  return out
}

const BROWSE = [
  ...VOCAB_LABELS.map((v) => ({ v, kind: 'Label' })),
  ...VOCAB_COUNTRIES.map((v) => ({ v, kind: 'Pressed in' })),
  ...VOCAB_GENRES.map((v) => ({ v, kind: 'Genre' })),
  ...VOCAB_COLOURS.map((v) => ({ v: `${v} vinyl`, q: v, kind: 'Colour' })),
]

// Quick "browse by" matches for what is typed so far.
export function browseMatches(text, max = 4) {
  const t = String(text || '').trim().toLowerCase()
  if (t.length < 2) return []
  const starts = BROWSE.filter((b) => b.v.toLowerCase().startsWith(t))
  const inside = BROWSE.filter((b) => !b.v.toLowerCase().startsWith(t) && b.v.toLowerCase().includes(t))
  return [...starts, ...inside].slice(0, max)
}
