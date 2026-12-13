// Vinyl track positions look like "A1", "B3", or "C2" on a double LP. The first letter is the side.
export function sideOfPosition(position) {
  const m = /^\s*([A-Za-z])/.exec(String(position || ''))
  return m ? m[1].toUpperCase() : null
}

// Groups an album's tracks by side. Returns [] when the track list has no side information.
export function sidesOf(tracks) {
  if (!Array.isArray(tracks)) return []
  const map = new Map()
  for (const t of tracks) {
    const side = sideOfPosition(t.position)
    if (!side) continue
    if (!map.has(side)) map.set(side, [])
    map.get(side).push(t)
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([side, list]) => ({ side, tracks: list }))
}

export function sideLabel(side) {
  return `Side ${side}`
}
