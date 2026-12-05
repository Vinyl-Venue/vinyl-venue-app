// Suggests a sleeve grade and a disc grade for one copy of a record from the seller's own photos,
// using the Goldmine grading scale. It only ever SUGGESTS: the seller confirms or changes it in
// the app. It grades what is visible, says what it cannot judge from photos (surface noise,
// skips and anything else that needs the record to be played), and names photos that are missing.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}

const VISION_MODEL = 'claude-sonnet-5'
const MAX_PHOTOS = 12
const GRADES = ['M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P']

const RUBRIC = `GOLDMINE GRADING SCALE. Sleeves and records are graded independently.

RECORD (vinyl / media):
- M (Mint): absolutely perfect, no signs of wear or imperfections.
- NM (Near Mint, also written M-): nearly flawless, no obvious signs of wear or audible defects.
- VG+ (Very Good Plus): light scuffs, superficial scratches or minor signs of use that do not significantly affect playback.
- VG (Very Good): noticeable surface noise, scratches and groove wear, but the music remains enjoyable.
- G+ (Good Plus): significant surface noise and scratches, but plays through without skipping.
- G (Good): heavy wear, pronounced surface noise and scratches, but still plays through.
- F (Fair): severe damage, potentially skipping and repeating.
- P (Poor): severely damaged, cracked, warped or largely unplayable.

SLEEVE / JACKET:
- M: flawless, without any imperfections.
- NM: no visible creases, ring wear, seam splits or discoloration.
- VG+: minor corner wear, light creasing or slight edge wear.
- VG: noticeable ring wear, creases, small seam splits or writing.
- G+: considerable wear, seam splits and discoloration.
- G: heavy wear, substantial splitting, tape or writing.
- F: major structural damage, tearing or water damage.
- P: extremely damaged or falling apart.`

const PROMPT = `You are helping a vinyl seller grade ONE copy of a record from photos they took of it. Each photo is preceded by the label the seller gave it.

${RUBRIC}

Rules:
1. Judge only what you can actually see. Never invent a flaw and never assume there is none in an area you cannot see.
2. SLEEVE: grade from the cover photos (front, back, spine, corners, gatefold or inside spread, inner sleeve). Look for ring wear, creases, corner and edge wear, seam splits, writing, tape, stains, discolouration and tears.
3. RECORD: grade only the VISIBLE condition of the vinyl from the disc photos: scuffs, scratches, hairlines, marks, warping, label damage. Surface noise, pops, skips and anything else that needs the record to be played CANNOT be judged from a photo. Light scratches are often invisible in photos, so a clean-looking disc is a best case, not proof. Say so in "limits".
4. If there are no usable photos of the sleeve (or of the disc), set that grade to null and say what is missing. Do not guess from the other item.
5. When unsure between two grades, pick the LOWER one, because a buyer is protected by a conservative grade, and say so in the evidence.
6. "confidence" is "high", "medium" or "low": how well the photos let you judge that item. Disc confidence should rarely be "high".
7. "evidence" is 2 to 5 short plain-English points, each naming what you saw and in which photo (use the seller's labels). No marketing language.
8. "missingShots" lists photos that would let you grade more accurately (for example "Disc, side B under angled light", "Spine", "Corners and edges"). Empty list if nothing important is missing.
9. If a photo is blurry, dark or glared, say that in "limits" rather than reading detail into it.

Respond with ONLY this JSON, no markdown fences, no prose:
{"sleeve": {"grade": "VG+", "confidence": "medium", "evidence": ["..."], "limits": "..."} | null,
 "media": {"grade": "VG+", "confidence": "low", "evidence": ["..."], "limits": "..."} | null,
 "missingShots": ["..."],
 "summary": "one sentence a seller could read at a glance"}
Grades must be one of: ${GRADES.join(', ')}.`

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

function parseJson(text: string): any {
  const stripped = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '')
  try {
    return JSON.parse(stripped)
  } catch {
    const start = stripped.indexOf('{')
    const end = stripped.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(stripped.slice(start, end + 1))
    throw new Error('not json')
  }
}

function normalizeGrade(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const g = raw.trim().toUpperCase().replace('\u2212', '-')
  if (g === 'M-') return 'NM'
  if (g === 'EX' || g === 'E') return 'VG+'
  return GRADES.includes(g) ? g : null
}

function cleanItem(item: any) {
  if (!item || typeof item !== 'object') return null
  const grade = normalizeGrade(item.grade)
  if (!grade) return null
  const confidence = ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'low'
  return {
    grade,
    confidence,
    evidence: Array.isArray(item.evidence) ? item.evidence.filter((e: unknown) => typeof e === 'string').slice(0, 6) : [],
    limits: typeof item.limits === 'string' ? item.limits : ''
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json({ error: 'Anthropic API key not configured on the server.' }, 500)

  try {
    const { photos } = await req.json()
    if (!Array.isArray(photos) || photos.length === 0) return json({ error: 'No photos to look at.' }, 400)

    const used = photos
      .filter((p: any) => p && typeof p.url === 'string' && /^https:\/\//.test(p.url))
      .slice(0, MAX_PHOTOS)
    if (used.length === 0) return json({ error: 'No usable photo links.' }, 400)

    const content: unknown[] = []
    used.forEach((p: any, i: number) => {
      const label = typeof p.label === 'string' && p.label.trim() ? p.label.trim().slice(0, 60) : 'Unlabelled photo'
      content.push({ type: 'text', text: `Photo ${i + 1}: ${label}` })
      content.push({ type: 'image', source: { type: 'url', url: p.url } })
    })
    content.push({ type: 'text', text: PROMPT })

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: VISION_MODEL, max_tokens: 2000, messages: [{ role: 'user', content }] })
    })

    if (!res.ok) {
      console.error('Anthropic API error:', res.status, await res.text())
      return json({ error: `The photo check failed (${res.status}). Try again in a moment.` }, 502)
    }

    const data = await res.json()
    const block = (data.content || []).find((b: any) => b.type === 'text')
    if (!block) return json({ error: 'No answer came back.' }, 502)

    let parsed: any
    try {
      parsed = parseJson(block.text)
    } catch {
      console.error('Unparseable condition response:', block.text)
      return json({ error: 'Could not read the answer. Try again.' }, 502)
    }

    return json({
      sleeve: cleanItem(parsed.sleeve),
      media: cleanItem(parsed.media),
      missingShots: Array.isArray(parsed.missingShots) ? parsed.missingShots.filter((s: unknown) => typeof s === 'string').slice(0, 8) : [],
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      photosUsed: used.length
    })
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Unknown error' }, 500)
  }
})
