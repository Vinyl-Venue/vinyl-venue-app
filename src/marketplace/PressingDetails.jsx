import { useEffect, useState } from 'react'
import { pressingSignature } from './pressings'
import { discogsPreview } from '../utils'
import { compareMarkings } from './pressingMarkings'
import TipRow from '../InfoTip'

// Looked up once per pressing per page load.
const identifierCache = new Map()

// Compares the matrix / runout the owner entered with what Discogs lists for the pressing.
function useMarkingsResult(item) {
  const id = item.discogsReleaseId
  const [result, setResult] = useState(null)
  const hasText = !!(item.matrixNumber || item.deadwax)

  useEffect(() => {
    let cancelled = false
    setResult(null)
    if (!id || !hasText) return undefined
    const load = identifierCache.has(id)
      ? Promise.resolve(identifierCache.get(id))
      : discogsPreview(id).then(({ preview }) => { const ids = preview?.identifiers || null; if (ids) identifierCache.set(id, ids); return ids })
    load.then((ids) => { if (!cancelled && ids) setResult(compareMarkings(item, ids)) })
    return () => { cancelled = true }
  }, [id, item.matrixNumber, item.deadwax, hasText])

  return result
}

// Discogs lists a record's plant as part of its "edition" text ("Reissue, Specialty Pressing").
// Split it so the edition and the plant are shown as two separate facts.
function splitEdition(edition) {
  const parts = String(edition || '').split(',').map((p) => p.trim()).filter(Boolean)
  const plants = parts.filter((p) => /\b(pressing|pressed)\b/i.test(p))
  const editions = parts.filter((p) => !plants.includes(p))
  return {
    edition: editions.join(', '),
    pressedBy: plants.map((p) => p.replace(/\s*\b(pressing|pressed)\b\s*$/i, '').trim() || p).join(', ')
  }
}

const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '')

const TIPS = {
  Label: ['The record company that released it. It is printed on the centre label.', 'Elektra'],
  'Catalog #': ["The label's own reference number for this release, printed on the label and the sleeve spine.", '9 60396-1'],
  Format: ['The size, speed and type of disc.', 'LP, 12", 33 RPM'],
  Country: ['Where this version was released. It is not always where you bought it.', 'US'],
  Released: ['The year this particular pressing came out. It can differ from the album’s original year.', '1984'],
  Vinyl: ['The colour of the disc.', 'Red marble'],
  Edition: ['What kind of release this is. Discogs says “Reissue” when a release is not the first one for that album. A reissue can still be an early, official pressing.', 'Reissue, Remastered, Limited Edition'],
  'Pressed by': ['The plant that physically pressed the record. It is usually shown by a code on the label or in the runout.', 'Specialty, Pitman, Terre Haute'],
  'Numbered copy': ['Limited editions are numbered one by one.', 'No. 142 of 500'],
  Runout: ['Text etched or stamped into the blank area between the last groove and the label. It identifies the exact stamper, so it tells apart pressings that look identical.', '60396 A 3 MASTERDISK'],
  Barcode: ['The number under the barcode on the sleeve. Many records from before the mid-1980s have none.', '0 12345 67890 5']
}

// One block for one pressing: a single status line, then each fact once, each with a "?" that
// explains it. Works for both a listing and a shelf album.
function PressingDetails({ item, showCondition = true, notesLabel = 'Notes' }) {
  const markings = useMarkingsResult(item)
  const specialTags = Array.isArray(item.specialTags) ? item.specialTags.filter(Boolean) : []
  const styles = String(item.styles || '').split(',').map((v) => v.trim()).filter(Boolean)
  const { edition, pressedBy } = splitEdition(item.edition)

  // The runout and the deadwax are the same thing to most people, so show it once unless they really differ.
  const runout = item.matrixNumber || item.deadwax || ''
  const extraDeadwax = item.matrixNumber && item.deadwax && norm(item.matrixNumber) !== norm(item.deadwax) ? item.deadwax : ''

  const rows = [
    ['Label', item.label],
    ['Catalog #', item.catalogNumber],
    ['Format', item.format],
    ['Country', item.pressingCountry],
    ['Released', item.pressingYear || item.year],
    ['Vinyl', item.vinylColor],
    ['Edition', edition],
    ['Pressed by', pressedBy],
    ['Numbered copy', item.copyNumber ? `${item.copyNumber}${item.editionSize ? ` of ${item.editionSize}` : ''}` : item.editionSize ? `Limited to ${item.editionSize}` : ''],
    ['Runout', runout],
    ['Barcode', item.barcode]
  ].filter(([, v]) => v)

  const grades = showCondition && (item.sleeveCondition || item.mediaCondition)
  const hasStatus = item.pressingStatus === 'confirmed' || item.pressingStatus === 'verified' || item.pressingStatus === 'unconfirmed'
  const hasDiscogs = item.discogsReleaseId || item.discogsHave || item.discogsWant
  if (specialTags.length === 0 && rows.length === 0 && styles.length === 0 && !hasDiscogs && !hasStatus && !grades && !item.notes) return null

  // One status line instead of up to three separate ticks.
  let status = null
  if (item.pressingStatus === 'verified') {
    status = <p className="m-0 mb-2 text-[12px] text-[#4f7a56] font-semibold" title="The runout etched in this record matches the Discogs listing for this pressing.">&#10003; Verified by runout</p>
  } else if (item.pressingStatus === 'confirmed') {
    status = <p className="m-0 mb-2 text-[12px] text-[#4f7a56]">&#10003; Pressing confirmed{markings?.status === 'match' ? ' · runout matches Discogs' : ''}</p>
  } else if (item.pressingStatus === 'unconfirmed') {
    status = <p className="m-0 mb-2 text-[12px] text-text-muted">Pressing not confirmed. The seller couldn&rsquo;t tell which one this is, so check the details before you buy.</p>
  }

  return (
    <div className="mt-4 pt-4 border-t border-border font-sans">
      <p className="m-0 mb-2 font-mono text-[10px] tracking-wider uppercase text-text-faint">Pressing</p>
      {status}
      {markings?.status === 'partial' && (
        <p className="m-0 mb-2 text-[12px] text-text-muted">Runout partly matches the Discogs listing ({markings.matched.length} of {markings.total} marks found)</p>
      )}
      {markings?.status === 'mismatch' && (
        <p className="m-0 mb-2 text-[12px] text-[#b7791f]">Runout doesn&rsquo;t match the Discogs listing. Double-check this is the right pressing.</p>
      )}
      {specialTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2" aria-label="Special pressing tags">
          {specialTags.map((t) => (
            <span key={t} className="text-[11px] border border-accent text-accent px-2 py-0.5 rounded-full bg-bg">{t}</span>
          ))}
        </div>
      )}
      {grades && (
        <div className="mb-1">
          {item.mediaCondition && <TipRow label="Media">{item.mediaCondition}</TipRow>}
          {item.sleeveCondition && <TipRow label="Sleeve">{item.sleeveCondition}</TipRow>}
        </div>
      )}
      {rows.length > 0 && (
        <div>
          {rows.map(([k, v]) => (
            <TipRow key={k} label={k} tip={TIPS[k]?.[0]} example={TIPS[k]?.[1]}>{String(v)}</TipRow>
          ))}
          {extraDeadwax && <TipRow label="Also etched">{extraDeadwax}</TipRow>}
        </div>
      )}
      {styles.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {styles.map((st) => (
            <span key={st} className="text-[11px] text-text-muted border border-border px-2 py-0.5 rounded-full">{st}</span>
          ))}
        </div>
      )}
      {hasDiscogs && (
        <p className="m-0 mt-3 text-[12px] text-text-muted">
          {item.discogsHave || item.discogsWant ? `On Discogs: ${Number(item.discogsHave || 0).toLocaleString()} have · ${Number(item.discogsWant || 0).toLocaleString()} want` : ''}
          {item.discogsReleaseId && (
            <>
              {item.discogsHave || item.discogsWant ? ' · ' : ''}
              <a href={`https://www.discogs.com/release/${item.discogsReleaseId}`} target="_blank" rel="noreferrer" className="text-accent">View on Discogs</a>
            </>
          )}
        </p>
      )}
      {item.notes && (
        <div className="mt-3">
          <p className="m-0 mb-1 font-mono text-[10px] tracking-wider uppercase text-text-faint">{notesLabel}</p>
          <p className="m-0 text-[13px] text-text whitespace-pre-wrap">{item.notes}</p>
        </div>
      )}
    </div>
  )
}

export { pressingSignature }
export default PressingDetails
