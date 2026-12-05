import { useState } from 'react'
import SelectedPressingPreview from './marketplace/SelectedPressingPreview'
import { MATCH_LABELS } from './scanPressingMatch'

const PLACEHOLDER = "https://placehold.co/60x60/1c1a15/1c1a15"

const CONFIDENCE_COLORS = {
  high: 'bg-accent text-bg',
  medium: 'bg-[#b08d57] text-bg',
  low: 'bg-[#c1666b] text-bg'
}

// One row in the Scan Crate review list. Purely presentational — all the
// actual enrichment logic (searching Discogs, resolving ambiguous matches)
// lives in ScanCrateModal and is passed in via callbacks, so this stays
// easy to reason about on its own.
function ScanCrateReviewRow({ item, isDuplicate, onFieldChange, onToggleInclude, onSelectCandidate, onRetrySearch, onChangePressing }) {
  const coverUrl = item.enriched?.coverImageUrl || PLACEHOLDER
  const [comparingId, setComparingId] = useState(null)
  const [showOthers, setShowOthers] = useState(false)

  // Pressings that agree with the spine come first; the rest wait behind one tap so the
  // likely ones are not buried in a long list.
  const candidates = item.candidates || []
  const spineMatches = candidates.filter((c) => c.spineMatch)
  const others = candidates.filter((c) => !c.spineMatch)
  const foldOthers = spineMatches.length > 0 && others.length > 0 && !showOthers
  const visibleCandidates = foldOthers ? spineMatches : candidates
  const spineClues = [
    ['Edition', item.edition],
    ['Country', item.country],
    ['Year', item.year],
    ['Also', item.extraText]
  ].filter(([, v]) => v)

  return (
    <div className="bg-surface border border-border rounded p-3 font-sans">
      <div className="flex gap-3">
        <input
          type="checkbox"
          checked={item.included}
          onChange={() => onToggleInclude(item.key)}
          disabled={item.discogsStatus === 'searching' || item.discogsStatus === 'fetching'}
          className="mt-1 flex-shrink-0"
        />

        <img
          src={coverUrl}
          alt={item.title}
          className="w-14 h-14 object-cover rounded flex-shrink-0 bg-bg"
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1.5">
            <input
              type="text"
              value={item.title}
              onChange={(e) => onFieldChange(item.key, 'title', e.target.value)}
              placeholder="Title"
              className="flex-1 min-w-0 bg-bg border border-border text-text px-2 py-1 rounded text-sm"
            />
            <span className={`flex-shrink-0 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${CONFIDENCE_COLORS[item.confidence] || 'bg-border text-text-muted'}`}>
              {item.confidence || 'unknown'}
            </span>
          </div>

          <input
            type="text"
            value={item.artist}
            onChange={(e) => onFieldChange(item.key, 'artist', e.target.value)}
            placeholder="Artist"
            className="w-full bg-bg border border-border text-text px-2 py-1 rounded text-sm mb-1.5"
          />

          {item.note && (
            <p className="text-[11px] text-text-faint mb-1.5">{item.note}</p>
          )}

          {isDuplicate && (
            <p className="text-[11px] text-[#b08d57] font-bold mb-1.5">
              Already in your collection — left unchecked, check the box if you want to add this copy too
            </p>
          )}

          {(item.label || item.catalogNumber || spineClues.length > 0 || item.discogsStatus === 'none') && (
            <div className="mb-1.5">
              <p className="m-0 mb-0.5 text-[10px] uppercase tracking-wider text-text-faint">Read from the spine (fix anything misread, then search again)</p>
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <input
                  type="text"
                  value={item.label || ''}
                  onChange={(e) => onFieldChange(item.key, 'label', e.target.value)}
                  placeholder="Label"
                  aria-label="Label read from the spine"
                  className="w-40 min-w-0 bg-bg border border-border text-text px-2 py-1 rounded text-[12px]"
                />
                <input
                  type="text"
                  value={item.catalogNumber || ''}
                  onChange={(e) => onFieldChange(item.key, 'catalogNumber', e.target.value)}
                  placeholder="Catalog #"
                  aria-label="Catalog number read from the spine"
                  className={`w-32 min-w-0 bg-bg border text-text px-2 py-1 rounded text-[12px] font-mono ${item.catalogUnsure ? 'border-[#b7791f]' : 'border-border'}`}
                />
                <button
                  onClick={() => onRetrySearch(item.key)}
                  disabled={item.discogsStatus === 'searching' || item.discogsStatus === 'fetching'}
                  className="text-[11px] font-semibold bg-surface text-text border border-border-strong rounded px-2 py-1 cursor-pointer disabled:opacity-60"
                >
                  Search again
                </button>
              </div>
              {item.catalogUnsure && item.catalogNumber && (
                <p className="m-0 mb-1 text-[11px] text-[#b7791f]">
                  The catalog number was hard to read on the photo. Check it against your spine.
                </p>
              )}
              <div className="flex flex-wrap gap-1">
                {spineClues.map(([name, value]) => (
                  <span key={name} className="text-[11px] border border-border rounded px-1.5 py-0.5 bg-bg text-text">
                    <span className="text-text-faint">{name}: </span>{value}
                  </span>
                ))}
              </div>
            </div>
          )}

          {item.discogsStatus === 'searching' && (
            <p className="text-[11px] text-text-muted m-0">Searching Discogs...</p>
          )}

          {item.discogsStatus === 'fetching' && (
            <p className="text-[11px] text-text-muted m-0">Loading match details...</p>
          )}

          {item.discogsStatus === 'matched' && (
            <div>
              <p className="text-[11px] text-accent font-bold m-0">
                Matched on Discogs{item.enriched?.year ? ` · ${item.enriched.year}` : ''}
                {item.matchedBy ? ` · by ${MATCH_LABELS[item.matchedBy]}` : ''}
              </p>
              {(item.enriched?.label || item.enriched?.catalogNumber) && (
                <p className="text-[11px] text-text-muted m-0 mt-0.5">
                  {[item.enriched.label, item.enriched.catalogNumber, item.enriched.pressingCountry].filter(Boolean).join(' · ')}
                </p>
              )}
              {candidates.length > 1 && (
                <button
                  onClick={() => onChangePressing(item.key)}
                  className="text-[11px] text-accent bg-transparent border-0 cursor-pointer underline p-0 mt-0.5"
                >
                  Not this pressing? Change
                </button>
              )}
            </div>
          )}

          {item.discogsStatus === 'none' && (
            <div className="flex items-center gap-2">
              <p className="text-[11px] text-[#c1666b] m-0">No Discogs match</p>
              <button
                onClick={() => onRetrySearch(item.key)}
                className="text-[11px] text-accent bg-transparent border-0 cursor-pointer underline p-0"
              >
                Search again
              </button>
            </div>
          )}

          {item.discogsStatus === 'ambiguous' && (
            <div>
              <p className="text-[11px] text-text-muted mb-1.5">
                {spineMatches.length > 0
                  ? `${spineMatches.length} pressing${spineMatches.length === 1 ? '' : 's'} match${spineMatches.length === 1 ? 'es' : ''} what's on the spine. Pick yours, or tap Compare to check photos:`
                  : 'Multiple possible matches. Pick yours, or tap Compare to check photos:'}
              </p>
              <div className="flex flex-col gap-1.5 max-h-80 overflow-y-auto">
                {visibleCandidates.map((candidate) => {
                  const open = comparingId === candidate.id
                  return (
                    <div key={candidate.id} className={`bg-bg border rounded ${candidate.spineMatch ? 'border-accent' : 'border-border'}`}>
                      <div className="flex items-start gap-2 p-2">
                        <img src={candidate.thumb || PLACEHOLDER} alt="" className="w-12 h-12 object-cover rounded flex-shrink-0 bg-surface" />
                        <div className="min-w-0 flex-1">
                          <p className="m-0 text-[12px] font-semibold text-text truncate">{candidate.title}</p>
                          {(candidate.label || candidate.catno) && (
                            <p className={`m-0 text-[11px] break-words ${candidate.spineMatch ? 'text-accent font-bold' : 'text-text-muted'}`}>
                              {[candidate.label, candidate.catno].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          <p className="m-0 text-[11px] text-text-faint break-words">
                            {[candidate.year, candidate.country, candidate.format].filter(Boolean).join(' · ')}
                          </p>
                          {candidate.mergedCount > 0 && (
                            <p className="m-0 mt-0.5 text-[11px] text-text-muted">
                              {candidate.mergedCount} identical Discogs listing{candidate.mergedCount === 1 ? '' : 's'} merged into this one
                            </p>
                          )}
                          {candidate.lookAlike && (
                            <p className="m-0 mt-0.5 text-[11px] text-[#b7791f]">
                              {candidate.onlyHere?.length > 0
                                ? `Only this listing shows: ${candidate.onlyHere.join('; ')}`
                                : 'Same details as the other listing here, but it lists fewer markings'}
                            </p>
                          )}
                          <a
                            href={`https://www.discogs.com/release/${candidate.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-accent underline"
                          >
                            View on Discogs
                          </a>
                          {candidate.spineReasons?.length > 0 && (
                            <span className={`inline-block mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded ${candidate.spineMatch === 'catalog-close' ? 'bg-[#b08d57] text-bg' : candidate.spineMatch ? 'bg-accent text-bg' : 'bg-border text-text-muted'}`}>
                              Matches spine: {candidate.spineReasons.join(', ')}
                            </span>
                          )}
                          {candidate.spineMatch === 'catalog-close' && (
                            <p className="m-0 mt-0.5 text-[11px] text-[#b7791f]">
                              This listing is {candidate.catno}; the photo read {item.catalogNumber}. One character differs, so check the digits on your spine.
                            </p>
                          )}
                          {candidate.spineMatch === 'label' && item.catalogNumber && (
                            <p className="m-0 mt-0.5 text-[11px] text-text-muted">
                              Different catalog number from the spine ({item.catalogNumber}).
                            </p>
                          )}
                        </div>
                        <div className="flex flex-col gap-1 flex-shrink-0">
                          <button
                            onClick={() => onSelectCandidate(item.key, candidate.id)}
                            className="text-[11px] font-semibold bg-accent text-bg border-0 rounded px-2 py-1 cursor-pointer"
                          >
                            This is mine
                          </button>
                          <button
                            onClick={() => setComparingId(open ? null : candidate.id)}
                            className="text-[11px] bg-transparent text-text-muted border border-border rounded px-2 py-1 cursor-pointer hover:border-accent hover:text-accent"
                          >
                            {open ? 'Hide' : 'Compare'}
                          </button>
                        </div>
                      </div>
                      {open && (
                        <div className="px-2 pb-2">
                          <SelectedPressingPreview
                            releaseId={candidate.id}
                            heading="Compare with your record"
                            details={{ year: candidate.year, country: candidate.country, label: candidate.label, catno: candidate.catno, format: candidate.format }}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {foldOthers && (
                <button
                  onClick={() => setShowOthers(true)}
                  className="mt-1.5 text-[11px] text-accent bg-transparent border-0 cursor-pointer underline p-0"
                >
                  Show {others.length} other pressing{others.length === 1 ? '' : 's'}
                </button>
              )}
              {!foldOthers && spineMatches.length > 0 && others.length > 0 && (
                <button
                  onClick={() => setShowOthers(false)}
                  className="mt-1.5 text-[11px] text-accent bg-transparent border-0 cursor-pointer underline p-0"
                >
                  Show only the {spineMatches.length} that match the spine
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default ScanCrateReviewRow