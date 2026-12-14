// Reads what a collector typed in the matrix / runout / deadwax / notes fields.
// Two jobs: check it against the identifiers Discogs lists for the pressing,
// and spot markings that make a copy more collectible. Both are indicative,
// not authoritative, and the UI says so.

const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

// Words people type around the etching that are not part of it.
const NOISE = new Set(['SIDE', 'RUNOUT', 'MATRIX', 'ETCHED', 'STAMPED', 'DEADWAX', 'DEAD', 'WAX', 'NO', 'RR9717X'])

// Pieces of an etching. Short pieces are kept on purpose: "A3", "B3", "1A" and "A7" are what tell
// two pressings apart, so throwing away anything under three characters (as this once did) left
// only the catalogue prefix, which every pressing shares. A lone "A" or "B" is just a side label.
function pieces(s) {
  return String(s || '')
    .toUpperCase()
    .split(/[\s,;|/.\-_:()]+/)
    .map(norm)
    .filter((t) => t && !NOISE.has(t) && !(t.length === 1 && /^[AB]$/.test(t)))
}

// Which Discogs identifiers describe the runout area.
const RUNOUT_TYPE = /matrix|runout|etch|stamper/i

// The runout text Discogs lists for a pressing, as lines of pieces.
function runoutLines(identifiers) {
  return identifiers
    .filter((i) => RUNOUT_TYPE.test(i.type || '') && (i.value || i.description))
    .map((i) => ({ joined: norm(i.value), parts: new Set(pieces(`${i.value} ${i.description || ''}`)) }))
    .filter((l) => l.parts.size > 0)
}

// The pieces every candidate's runout shares (for example the catalogue prefix "MFN" and "60").
// They say nothing about which pressing it is, so callers pass them to compareMarkings to be ignored.
export function commonRunoutPieces(identifierLists) {
  const lists = identifierLists.map(runoutLines).filter((l) => l.length > 0)
  if (lists.length < 2) return new Set()
  const sets = lists.map((lines) => new Set(lines.flatMap((l) => [...l.parts])))
  return new Set([...sets[0]].filter((t) => sets.every((st) => st.has(t))))
}

// item: { matrixNumber, deadwax }, identifiers: [{ type, value, description }]
// options.common: pieces to ignore because every candidate shares them.
// status: 'match' (the distinguishing parts appear in one Discogs runout line), 'partial', 'mismatch',
// 'no_data' (Discogs lists no runout text), 'common_only' (all that was typed is shared by every
// candidate, so it cannot tell them apart) or 'nothing_entered'.
export function compareMarkings(item, identifiers = [], options = {}) {
  const common = options.common || new Set()
  const typed = [item?.matrixNumber, item?.deadwax].filter(Boolean).join(' ')
  const all = [...new Set(pieces(typed))]
  if (all.length === 0) return { status: 'nothing_entered', matched: [], total: 0 }

  const lines = runoutLines(identifiers)
  if (lines.length === 0) return { status: 'no_data', matched: [], total: all.length }

  const mine = all.filter((t) => !common.has(t))
  if (mine.length === 0) return { status: 'common_only', matched: [], total: all.length }

  // A piece matches when a line has it exactly, or (for longer pieces) when it sits inside the line
  // written as one run, as in "MFN60A3A".
  const hit = (line, t) => line.parts.has(t) || (t.length >= 3 && line.joined.includes(t))
  // Pieces from any of the pressing's listed lines count (side A and side B are separate lines).
  const got = mine.filter((t) => lines.some((line) => hit(line, t)))
  // Pieces that every listed line of this pressing carries, that other pressings do not share, and that
  // were not typed (for example "RR 9717"). If they are missing from what was typed, a full match is not
  // certain, so it is shown as a partial one.
  const typedAll = new Set(all)
  const everyLine = [...lines[0].parts].filter((t) => lines.every((l) => l.parts.has(t)) && !common.has(t) && !typedAll.has(t))
  const ratio = got.length / mine.length
  let status = ratio >= 0.75 ? 'match' : got.length > 0 ? 'partial' : 'mismatch'
  if (status === 'match' && everyLine.length > 0 && mine.length >= 2) status = 'partial'
  return { status, matched: got, total: mine.length, missing: everyLine }
}

// Markings worth rarity points. Deliberately short: only ones that are widely
// recognised. Points are capped by the caller.
const MARKINGS = [
  [/hand[\s-]?etched|etched (message|text|note)|scratched (message|text)|handwritten|hand[\s-]?scratched/i, 3, 'Hand-etched message'],
  [/\bRL\b|robert ludwig|\bsterling\b|masterdisk|\bporky\b|pecko duck|kendun|bernie grundman|\bBG\b/i, 3, 'Mastering engineer mark']
]

export function detectMarkings(item) {
  const text = [item?.matrixNumber, item?.deadwax, item?.notes].filter(Boolean).join(' ')
  const found = []
  let points = 0
  for (const [re, pts, label] of MARKINGS) {
    if (re.test(text)) { points += pts; found.push(label) }
  }
  return { points, found, hasText: text.trim().length > 0 }
}
