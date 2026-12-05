import { useState } from 'react'
import { supabase } from './supabaseClient'

// "Suggest condition from my photos": reads this listing's photos against the Goldmine scale
// and proposes a sleeve grade and a disc grade, with the evidence. It never saves anything on
// its own; the seller taps to accept each one.

const CONFIDENCE_TEXT = {
  high: 'Photos show this clearly',
  medium: 'Photos show this reasonably well',
  low: 'Photos only partly show this'
}

async function applyGrade({ albumId, field, grade }) {
  const column = field === 'sleeve' ? 'sleeve_condition' : 'media_condition'
  const { error: albumError } = await supabase.from('albums').update({ [column]: grade }).eq('id', albumId)
  if (albumError) {
    console.error('Error saving suggested grade:', albumError.message)
    return false
  }
  // The listing keeps its own copy of the grade that buyers see.
  const { error: listingError } = await supabase
    .from('listings')
    .update({ [column]: grade })
    .eq('album_id', albumId)
    .eq('status', 'active')
  if (listingError) console.error('Error updating listing grade:', listingError.message)
  window.dispatchEvent(new CustomEvent('vv:album-condition-changed', { detail: { albumId, field, grade } }))
  return true
}

function GradeBlock({ title, item, current, applying, onApply }) {
  if (!item) {
    return (
      <div className="rounded border border-border bg-bg p-2.5">
        <p className="m-0 text-[11px] uppercase tracking-wide text-text-faint">{title}</p>
        <p className="m-0 mt-1 text-xs text-text-muted">Not enough photos to suggest a grade.</p>
      </div>
    )
  }
  const same = current === item.grade
  return (
    <div className="rounded border border-border bg-bg p-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="m-0 text-[11px] uppercase tracking-wide text-text-faint">{title}</p>
        <p className="m-0 text-[11px] text-text-muted">{current ? `Your grade: ${current}` : 'No grade set yet'}</p>
      </div>
      <p className="m-0 mt-1 text-lg font-bold text-text">{item.grade}</p>
      <p className="m-0 text-[11px] text-text-muted">{CONFIDENCE_TEXT[item.confidence]}</p>
      {item.evidence.length > 0 && (
        <ul className="mt-2 mb-0 pl-4 text-xs text-text leading-snug">
          {item.evidence.map((e, i) => <li key={i}>{e}</li>)}
        </ul>
      )}
      {item.limits && <p className="m-0 mt-2 text-[11px] text-text-muted italic">{item.limits}</p>}
      {same ? (
        <p className="m-0 mt-2 text-xs text-accent">Matches the grade you have.</p>
      ) : (
        <button
          type="button"
          disabled={applying}
          onClick={onApply}
          className="mt-2 text-xs text-accent bg-transparent border border-border rounded px-2.5 py-1.5 cursor-pointer hover:border-accent disabled:opacity-50"
        >
          {applying ? 'Saving…' : `Use ${item.grade} for ${title.toLowerCase()}`}
        </button>
      )}
    </div>
  )
}

function ConditionSuggestion({ photos, albumId, sleeve, media }) {
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [applying, setApplying] = useState('')

  async function handleSuggest() {
    setLoading(true)
    setError('')
    setResult(null)
    const { data, error: fnError } = await supabase.functions.invoke('suggest-condition', {
      body: { photos: photos.slice(0, 12).map((p) => ({ url: p.image_url, label: p.label || '' })) }
    })
    setLoading(false)
    if (fnError || !data || data.error) {
      console.error('suggest-condition failed:', fnError || (data && data.error))
      setError((data && data.error) || 'Could not check the photos right now. Please try again.')
      return
    }
    setResult(data)
  }

  async function handleApply(field, grade) {
    setApplying(field)
    const ok = await applyGrade({ albumId, field, grade })
    setApplying('')
    if (!ok) setError('Could not save that grade. Please try again.')
  }

  const noPhotos = !photos || photos.length === 0

  return (
    <div className="mt-3 pt-3 border-t border-border font-sans">
      <p className="text-xs text-text-muted mb-2 mt-0">
        <strong className="text-text">Check my grade</strong>: get a suggested sleeve and disc grade
        (Goldmine scale) from your photos. It only suggests; you decide.
      </p>
      <button
        type="button"
        onClick={handleSuggest}
        disabled={loading || noPhotos}
        className="text-xs text-accent bg-transparent border border-border rounded px-2.5 py-1.5 cursor-pointer hover:border-accent disabled:opacity-50 disabled:cursor-default"
      >
        {loading ? 'Looking at your photos… about 20 seconds' : noPhotos ? 'Add photos first' : result ? 'Check again' : 'Suggest condition from photos'}
      </button>
      {error && <p className="text-xs text-[#c1666b] mt-2 mb-0">{error}</p>}

      {result && (
        <div className="mt-3 flex flex-col gap-2.5">
          {result.summary && <p className="m-0 text-sm text-text">{result.summary}</p>}
          <GradeBlock title="Sleeve" item={result.sleeve} current={sleeve} applying={applying === 'sleeve'} onApply={() => handleApply('sleeve', result.sleeve.grade)} />
          <GradeBlock title="Disc" item={result.media} current={media} applying={applying === 'media'} onApply={() => handleApply('media', result.media.grade)} />
          <p className="m-0 text-[11px] text-text-muted leading-snug">
            This is based on photos only. Surface noise, pops and skips can't be seen, so listen to the
            record before you confirm the disc grade. Out of {result.photosUsed} photo{result.photosUsed === 1 ? '' : 's'} checked.
          </p>
          {result.missingShots.length > 0 && (
            <div className="text-xs text-text-muted">
              <p className="m-0 mb-1 text-text">More photos would sharpen this:</p>
              <ul className="m-0 pl-4 leading-snug">
                {result.missingShots.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default ConditionSuggestion
