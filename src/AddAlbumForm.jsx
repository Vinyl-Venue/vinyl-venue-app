import { useState, useEffect, useRef } from 'react'
import AutocompleteInput from './AutocompleteInput'
import SmartField from './SmartField'
import { scanBarcodeFromFile } from './barcodeScan'
import PressingFinder from './marketplace/PressingFinder'
import PressingCompare from './marketplace/PressingCompare'
import { searchEtchings, describeSearch } from './marketplace/searchEtchings'
import { logIdentification, newIdentificationSession, summarizeRead } from './identificationLog'
import { clearLabelPhotos } from './readRunout'
import SelectedPressingPreview from './marketplace/SelectedPressingPreview'
import SelectWithCustom from './SelectWithCustom'
import { withVocab, VOCAB_LABELS, VOCAB_COUNTRIES, VOCAB_COLOURS } from './discogsVocab'
import SpecialTagsInput from './SpecialTagsInput'
import RunoutPhotoButton from './marketplace/RunoutPhotoButton'
import { supabase } from './supabaseClient'
import AcquisitionFields from './history/AcquisitionFields'
import { EMPTY_ACQUISITION, hasAcquisition } from './history/eventData'
import { discogsSearch, discogsFetchRelease, discogsVersions } from './utils'
import ReferenceLookup from './ReferenceLookup'

export const CONDITION_OPTIONS = [
  { value: '', label: 'Select condition' },
  { value: 'M', label: 'Mint (M)' },
  { value: 'NM', label: 'Near Mint (NM)' },
  { value: 'VG+', label: 'Very Good Plus (VG+)' },
  { value: 'VG', label: 'Very Good (VG)' },
  { value: 'G+', label: 'Good / Good Plus (G, G+)' },
  { value: 'F/P', label: 'Fair / Poor (F, P)' }
]

export const GENRE_OPTIONS = [
  'Rock', 'Jazz', 'Pop', 'Hip Hop', 'Classical', 'Electronic', 'Folk',
  'Country', 'R&B / Soul', 'Blues', 'Reggae', 'Metal', 'Punk', 'Funk',
  'World', 'Soundtrack'
]

export const SUBGENRE_MAP = {
  'Rock': ['Alternative Rock', 'Classic Rock', 'Progressive Rock', 'Psychedelic Rock', 'Garage Rock', 'Southern Rock', 'Arena Rock'],
  'Jazz': ['Bebop', 'Smooth Jazz', 'Fusion', 'Swing', 'Cool Jazz', 'Free Jazz', 'Latin Jazz'],
  'Pop': ['Synthpop', 'Indie Pop', 'Dance Pop', 'Dream Pop', 'Power Pop', 'Baroque Pop'],
  'Hip Hop': ['East Coast Rap', 'West Coast Rap', 'Southern Hip Hop', 'Trap', 'Boom Bap', 'Conscious Hip Hop', 'Golden Age Hip Hop'],
  'Classical': ['Baroque', 'Romantic', 'Classical Era', 'Modern Classical', 'Opera', 'Chamber Music'],
  'Electronic': ['House', 'Techno', 'Ambient', 'Drum and Bass', 'Trance', 'Downtempo', 'IDM'],
  'Folk': ['Americana', 'Contemporary Folk', 'Traditional Folk', 'Indie Folk'],
  'Country': ['Bluegrass', 'Outlaw Country', 'Country Pop', 'Honky Tonk', 'Alt-Country'],
  'R&B / Soul': ['Motown', 'Neo-Soul', 'Contemporary R&B', 'Funk Soul', 'Quiet Storm'],
  'Blues': ['Delta Blues', 'Chicago Blues', 'Electric Blues', 'Blues Rock'],
  'Reggae': ['Ska', 'Dub', 'Roots Reggae', 'Dancehall'],
  'Metal': ['Thrash Metal', 'Doom Metal', 'Heavy Metal', 'Death Metal', 'Black Metal', 'Nu Metal'],
  'Punk': ['Hardcore Punk', 'Pop Punk', 'Post-Punk', 'Punk Rock'],
  'Funk': ['P-Funk', 'Funk Rock', 'Go-Go'],
  'World': ['Afrobeat', 'Latin', 'Bossa Nova', 'Flamenco'],
  'Soundtrack': ['Film Score', 'Video Game Music', 'Musical Theatre']
}

const inputClass = "bg-surface border border-border text-text px-3 py-2 rounded font-sans text-sm"
const selectClass = "bg-surface border border-border text-text px-3 py-2 rounded font-sans text-sm"

function AddAlbumForm({
  onAddAlbum,
  onUpdateAlbum,
  editingAlbum,
  onCancelEdit,
  existingTitles,
  existingArtists,
  existingLabels,
  existingPressingCountries,
  existingAlbums = [],
  wantMode = false
}) {
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [year, setYear] = useState('')
  const [genre, setGenre] = useState('')
  const [subgenre, setSubgenre] = useState('')
  const [imageFile, setImageFile] = useState(null)
  const [ownCoverOpen, setOwnCoverOpen] = useState(false)
  const [imagePreviewUrl, setImagePreviewUrl] = useState('')
  const [discogsImageUrl, setDiscogsImageUrl] = useState('')
  const [tracklist, setTracklist] = useState(null)
  const [credits, setCredits] = useState(null)
  const [label, setLabel] = useState('')
  const [pressingCountry, setPressingCountry] = useState('')
  const [matrixNumber, setMatrixNumber] = useState('')
  const [deadwax, setDeadwax] = useState('')
  const [discogsMeta, setDiscogsMeta] = useState({})
  const [catalogNumber, setCatalogNumber] = useState('')
  const [format, setFormat] = useState('')
  const [vinylColor, setVinylColor] = useState('')
  const [edition, setEdition] = useState('')
  const [copyNumber, setCopyNumber] = useState('')
  const [editionSize, setEditionSize] = useState('')
  const [pressingYear, setPressingYear] = useState('')
  const [barcode, setBarcode] = useState('')
  const [notes, setNotes] = useState('')
  const [acquisition, setAcquisition] = useState(EMPTY_ACQUISITION)
  const [sleeveCondition, setSleeveCondition] = useState('')
  const [mediaCondition, setMediaCondition] = useState('')
  const [specialTags, setSpecialTags] = useState([])

  const [discogsResults, setDiscogsResults] = useState([])
  const [discogsSearching, setDiscogsSearching] = useState(false)
  const [discogsLoadingId, setDiscogsLoadingId] = useState(null)
  const [discogsError, setDiscogsError] = useState('')
  const [versions, setVersions] = useState([])
  const [versionsTotal, setVersionsTotal] = useState(null)
  // The other pressings that were on offer when one was picked, so the seller can go back to them
  // without searching again.
  const [savedChoices, setSavedChoices] = useState(null)
  const [compareOpen, setCompareOpen] = useState(false)
  // Pressings the collector has ruled out ("Not a match"); they stay out of the list until restored.
  const [rejectedIds, setRejectedIds] = useState(() => new Set())
  // What the form held just before a pressing was picked, so "Not a match" can put it back.
  const [prePick, setPrePick] = useState(null)
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [albumHint, setAlbumHint] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [scanNote, setScanNote] = useState('')
  const [searchDetail, setSearchDetail] = useState('')
  // Values chosen from the type-ahead list. While the field still holds that exact
  // text, the other field is limited to what belongs to it.
  const [pickedTitle, setPickedTitle] = useState('')
  const [pickedArtist, setPickedArtist] = useState('')
  const [discogsFormat, setDiscogsFormat] = useState('Vinyl')
  // The long list of pressing fields (label, country, catalog number, matrix, ...) stays folded away:
  // Discogs fills them in when a pressing is picked, so they only open for a manual entry or a correction.
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [purchaseOpen, setPurchaseOpen] = useState(false)
  const [acquisitionOpen, setAcquisitionOpen] = useState(false)
  const [barcodeMenu, setBarcodeMenu] = useState(false)
  const [justAdded, setJustAdded] = useState('')
  // Set when this pressing is already on the shelf; the person decides whether it is a second copy.
  const [dupWarning, setDupWarning] = useState(null)
  const dupAck = useRef('')
  const formRef = useRef(null)
  const lastAutoKey = useRef('')
  const lastFilterKey = useRef('')
  const latest = useRef({})

  useEffect(() => {
    if (editingAlbum) {
      // Moving from one album to the next (the identify queue) must not keep the last album's matches.
      setDiscogsResults([])
      setVersions([])
      setSavedChoices(null)
      setRejectedIds(new Set())
      setPrePick(null)
      setPickedTitle('')
      setPickedArtist('')
      setDiscogsError('')
      setScanNote('')
      setCompareOpen(false)
      newIdentificationSession()
      clearLabelPhotos()
      lastAutoKey.current = ''
      lastFilterKey.current = ''
      setDetailsOpen(true)
      setTitle(editingAlbum.title || '')
      setArtist(editingAlbum.artist || '')
      setYear(editingAlbum.year ? String(editingAlbum.year) : '')
      setGenre(editingAlbum.genre || '')
      setSubgenre(editingAlbum.subgenre || '')
      setImageFile(null)
      setOwnCoverOpen(false)
      setImagePreviewUrl(editingAlbum.imageUrl || '')
      setDiscogsImageUrl('')
      setTracklist(editingAlbum.tracklist || null)
      setCredits(editingAlbum.credits || null)
      setLabel(editingAlbum.label || '')
      setPressingCountry(editingAlbum.pressingCountry || '')
      setMatrixNumber(editingAlbum.matrixNumber || '')
      setDeadwax(editingAlbum.deadwax || '')
      setDiscogsMeta({
        discogsReleaseId: editingAlbum.discogsReleaseId || null,
        discogsMasterId: editingAlbum.discogsMasterId || null,
        styles: editingAlbum.styles || '',
        discogsHave: editingAlbum.discogsHave ?? null,
        discogsWant: editingAlbum.discogsWant ?? null,
        pressingStatus: editingAlbum.pressingStatus || ''
      })
      setCatalogNumber(editingAlbum.catalogNumber || '')
      setFormat(editingAlbum.format || '')
      setVinylColor(editingAlbum.vinylColor || '')
      setEdition(editingAlbum.edition || '')
      setCopyNumber(editingAlbum.copyNumber ? String(editingAlbum.copyNumber) : '')
      setEditionSize(editingAlbum.editionSize ? String(editingAlbum.editionSize) : '')
      setPressingYear(editingAlbum.pressingYear ? String(editingAlbum.pressingYear) : '')
      setBarcode(editingAlbum.barcode || '')
      setNotes(editingAlbum.notes || '')
      setSleeveCondition(editingAlbum.sleeveCondition || '')
      setMediaCondition(editingAlbum.mediaCondition || '')
      setSpecialTags(editingAlbum.specialTags || [])
      setPurchaseOpen(!!(editingAlbum.copyNumber || editingAlbum.editionSize || (editingAlbum.specialTags || []).length))
    }
  }, [editingAlbum])

  function resetForm() {
    newIdentificationSession()
    setSearchDetail('')
    setCompareOpen(false)
    clearLabelPhotos()
    setDupWarning(null)
    setTitle('')
    setArtist('')
    setYear('')
    setGenre('')
    setSubgenre('')
    setImageFile(null)
    setOwnCoverOpen(false)
    setImagePreviewUrl('')
    setDiscogsImageUrl('')
    setTracklist(null)
    setCredits(null)
    setDiscogsMeta({})
    setLabel('')
    setPressingCountry('')
    setMatrixNumber('')
    setDeadwax('')
    setCatalogNumber('')
    setFormat('')
    setVinylColor('')
    setEdition('')
    setCopyNumber('')
    setEditionSize('')
    setPressingYear('')
    setBarcode('')
    setNotes('')
    setAcquisition(EMPTY_ACQUISITION)
    setSleeveCondition('')
    setMediaCondition('')
    setSpecialTags([])
    setDiscogsResults([])
    setVersions([])
    setSavedChoices(null)
    setRejectedIds(new Set())
    setPrePick(null)
    setPickedTitle('')
    setPickedArtist('')
    setDiscogsError('')
    setDetailsOpen(false)
    setPurchaseOpen(false)
    setAcquisitionOpen(false)
    setBarcodeMenu(false)
    lastAutoKey.current = ''
    lastFilterKey.current = ''
  }

  function handleGenreChange(newGenre) {
    setGenre(newGenre)
    setSubgenre('')
  }

  function handleFileChange(event) {
    const file = event.target.files[0]

    if (!file) {
      setImageFile(null)
      setImagePreviewUrl(discogsImageUrl || '')
      return
    }

    setImageFile(file)
    setImagePreviewUrl(URL.createObjectURL(file))
  }

  // Pulls every vinyl pressing of the album the results belong to, for the
  // guided finder. Returns how many pressings the results did not already cover.
  // What the user already typed that Discogs can filter pressings by.
  function typedFilters() {
    return { label: label.trim(), country: pressingCountry.trim(), released: pressingYear ? String(pressingYear).trim() : '' }
  }

  // Discogs does not always file every pressing under the album's main listing (a special
  // audiophile reissue such as a Mobile Fidelity one often sits apart), so when a label or
  // catalogue number has been typed, also search Discogs directly for it and merge what it finds.
  async function searchTypedPressings() {
    const lab = label.trim()
    const cat = catalogNumber.trim()
    if (!lab && !cat) return []
    const t = (title || pickedTitle || '').trim()
    const a = (artist || pickedArtist || '').trim()
    if (!t && !a) return []
    let { results } = await discogsSearch(t, a, { label: lab, catno: cat, format: discogsFormat })
    if ((!results || results.length === 0) && lab) {
      // Discogs' label filter wants the exact label name; a looser text search copes with "mobile fidelity".
      const loose = await discogsSearch(t, a, { q: lab, format: discogsFormat })
      results = loose.results || []
    }
    return (results || []).map((r) => ({ ...r, barcodeMatch: false }))
  }

  function mergeVersions(cur, more) {
    const have = new Set(cur.map((v) => v.id))
    const fresh = more.filter((v) => !have.has(v.id))
    return fresh.length ? [...cur, ...fresh] : cur
  }

  // Pulls the pressings the typed label / country / year point to, and merges them in.
  async function handleLoadMore() {
    const [fromMaster, fromSearch] = await Promise.all([
      albumHint?.masterId
        ? discogsVersions(albumHint.masterId, discogsFormat, { ...typedFilters(), skipBase: true })
        : Promise.resolve({ versions: [], total: 0 }),
      searchTypedPressings()
    ])
    const more = [...(fromMaster.versions || []).map((v) => ({ ...v, barcodeMatch: false })), ...fromSearch]
    if (more.length === 0) return
    setVersions((cur) => mergeVersions(cur, more))
    if (fromMaster.total) setVersionsTotal((t) => Math.max(t || 0, fromMaster.total))
  }

  async function loadVersions(results, tagBarcodeMatches) {
    const masterIds = [...new Set(results.map((r) => r.masterId).filter(Boolean))]
    if (masterIds.length !== 1) return 0
    const { versions: all, total } = await discogsVersions(masterIds[0], discogsFormat, typedFilters())
    setVersionsTotal(total || all.length)
    const matched = new Set(results.map((r) => r.id))
    setVersions(all.map((v) => ({ ...v, barcodeMatch: tagBarcodeMatches && matched.has(v.id) })))
    setAlbumHint({ masterId: masterIds[0], name: results[0]?.title || '' })
    logIdentification('search', { kind: 'album', masterId: String(masterIds[0]), total: all.length })
    lastFilterKey.current = filterKey()
    searchTypedPressings().then((extra) => { if (extra.length) setVersions((cur) => mergeVersions(cur, extra)) })
    return all.filter((v) => !matched.has(v.id)).length
  }

  // Picking an album from the type-ahead fills the basics and loads every
  // vinyl pressing of it, so the guided finder can take over right away.
  async function handlePickAlbum(item) {
    setTitle(item.title)
    setArtist(item.artist)
    setPickedTitle(item.title)
    setPickedArtist(item.artist)
    if (item.year && !year.trim()) setYear(String(item.year))
    setDiscogsResults([])
    setVersions([])
    setSavedChoices(null)
    setScanNote('')
    setDiscogsError('')
    if (!item.masterId) return
    setDiscogsSearching(true)
    const { versions: all, total } = await discogsVersions(item.masterId, discogsFormat, typedFilters())
    setVersionsTotal(total || (all ? all.length : null))
    setDiscogsSearching(false)
    if (!all || all.length === 0) {
      setDiscogsError('No pressings found for that album on Discogs. You can still fill in the details by hand.')
      return
    }
    setVersions(all.map((v) => ({ ...v, barcodeMatch: false })))
    setAlbumHint({ masterId: item.masterId, name: `${item.artist} - ${item.title}` })
    logIdentification('search', { kind: 'album', masterId: String(item.masterId), total: all.length })
    lastFilterKey.current = filterKey()
    searchTypedPressings().then((extra) => { if (extra.length) setVersions((cur) => mergeVersions(cur, extra)) })
    setScanNote(`${total && total > all.length ? `${all.length} of ${total}` : all.length} pressing${all.length === 1 ? '' : 's'} of this album loaded. Answer the questions below to pick the one you want.`.replace('pick the one you want', wantMode ? 'pick the one you want' : 'pick yours'))
  }

  // The seller can't tell which pressing: keep the album, mark the pressing unconfirmed.
  function handleCantTell(cands) {
    const hint = albumHint || {}
    const [hintArtist, ...rest] = String(hint.name || '').split(' - ')
    if (!artist.trim() && rest.length) setArtist(hintArtist.replace(/\s\(\d+\)$/, ''))
    if (!title.trim()) setTitle(rest.length ? rest.join(' - ') : (cands[0]?.title || ''))
    const years = cands.map((c) => parseInt(String(c.year || '').slice(0, 4), 10)).filter(Boolean)
    if (!year.trim() && years.length) setYear(String(Math.min(...years)))
    setDiscogsMeta({ discogsMasterId: hint.masterId || null, pressingStatus: 'unconfirmed' })
    setDiscogsResults([])
    setVersions([])
    setSavedChoices(null)
    setScanNote('Saved at album level. The pressing will show as not confirmed until you pick one.')
  }

  // Search Discogs by an exact barcode — usually lands on the right pressing.
  async function searchByBarcode(code) {
    setDiscogsSearching(true)
    setDiscogsError('')
    setDiscogsResults([])
    setVersions([])
    setSavedChoices(null)
    const { results, error } = await discogsSearch('', '', { barcode: code, format: discogsFormat })
    setDiscogsSearching(false)
    if (error) { setDiscogsError(error); return }
    setDiscogsResults(results)
    setVersions([])
    // A barcode often matches only some pressings (reissues reuse codes, and
    // older entries may have none), so also pull every vinyl pressing of the
    // album so the right one can be picked by year and country.
    const more = await loadVersions(results, true)
    setScanNote(
      results.length === 0
        ? `Barcode ${code} isn't on Discogs for this format. Try searching by title and artist.`
        : results.length === 1
          ? `Barcode ${code} matched one pressing — pick it below to fill in the details.`
          : `Barcode ${code} matched ${results.length} pressings — pick the one that matches your record.`
    )
    if (more > 0) setScanNote((n) => `${n} Barcodes are often shared with reissues, so ${more} more pressing${more === 1 ? '' : 's'} of this album ${more === 1 ? 'is' : 'are'} listed below. Check the year and country on your record.`)
  }

  async function handleBarcodePhoto(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setScanning(true)
    setScanNote('')
    setDiscogsError('')
    let code = null
    try {
      code = await scanBarcodeFromFile(file)
    } catch (err) {
      console.error('Barcode scan failed:', err)
    }
    setScanning(false)
    if (!code) {
      setScanNote("Couldn't read a barcode in that photo. Try a closer, well-lit shot of just the barcode, or type the numbers into the Barcode field.")
      return
    }
    setBarcode(code)
    await searchByBarcode(code)
  }

  // Search Discogs by the text etched into the runout. Exact phrase first, then a looser match.
  // Searches Discogs with several etchings (each on its own, then combined), so a second and third etching narrow
  // the list instead of being ignored. `lines` are strings or {text} objects; Discogs matches one phrase per search.
  // What the centre label says, falling back to what is already in the form: the catalogue number, label and country
  // are facts printed on the record, so they are used to rank the pressings the etchings find.
  function labelContext(lbl) {
    return {
      catno: (lbl && lbl.catalogNumber) || catalogNumber,
      label: (lbl && lbl.labelName) || label,
      country: (lbl && lbl.country) || pressingCountry,
      artist: (lbl && lbl.artist) || artist
    }
  }

  async function searchByEtchings(lines, readCount = 0, ctx = null) {
    setScanNote('')
    setSearchDetail('')
    setDiscogsSearching(true)
    setDiscogsError('')
    setDiscogsResults([])
    setVersions([])
    setSavedChoices(null)
    const out = await searchEtchings(lines, discogsSearch, discogsFormat, ctx || labelContext(null))
    setDiscogsSearching(false)
    logIdentification('search', { kind: 'etchings', terms: out.terms, stages: out.stages, catno: out.cat ? out.cat.text : null, summary: out.summary, total: out.results.length, top: out.results.slice(0, 10).map((r) => String(r.id)), error: out.error || null })
    if (out.error) { setDiscogsError(out.error); return }
    if (out.terms.length === 0 && !out.cat) {
      setDiscogsError('Those etchings are too short to search Discogs with. Add the title and artist, or a longer matrix number, and search again.')
      return
    }
    if (out.results.length === 0) {
      setDiscogsError(`Nothing on Discogs lists ${[...out.terms.map((t) => `"${t.text}"`), ...(out.cat ? [`catalogue number "${out.cat.text}"`] : [])].join(' or ')}. Check the spelling of each etching, or add the title and artist and search again.`)
      return
    }
    setDiscogsResults(out.results)
    const said = describeSearch(out, readCount)
    setScanNote(said.short)
    setSearchDetail(said.detail)
  }

  async function handleDiscogsSearch() {
    // A typed barcode is enough on its own when there's no title or artist yet.
    if (title.trim() === '' && artist.trim() === '' && barcode.trim() !== '') {
      setScanNote('')
      await searchByBarcode(barcode.replace(/\D/g, ''))
      return
    }
    // Runout / matrix text alone is enough too: Discogs indexes it, so it can identify the pressing.
    const runoutText = (deadwax || matrixNumber || '').split(/\r?\n/)[0].trim()
    if (title.trim() === '' && runoutText !== '') {
      const parts = runoutText.split(/\s+\/\s+/)
      await searchByEtchings(parts, parts.length)
      return
    }
    if (title.trim() === '' && artist.trim() === '') {
      setDiscogsError('Enter a title, artist, barcode or the runout text first.')
      return
    }
    setScanNote('')

    setDiscogsSearching(true)
    setDiscogsError('')
    setDiscogsResults([])
    setVersions([])
    setSavedChoices(null)

    const { results, error } = await discogsSearch(title, artist, { label, year, format: discogsFormat })

    setDiscogsSearching(false)

    if (error) {
      console.error('Discogs search error:', error)
      setDiscogsError(error)
      return
    }

    setDiscogsResults(results)
    if (results.length === 0) {
      setDiscogsError('No matches found on Discogs.')
      return
    }
    await loadVersions(results, false)
  }

  async function handleSelectRelease(result, extra = {}) {
    setDiscogsLoadingId(result.id)
    setDiscogsError('')

    const { release, error } = await discogsFetchRelease(result.id)

    setDiscogsLoadingId(null)

    if (error) {
      console.error('Error fetching release:', error)
      setDiscogsError('Could not load that release — try another result.')
      return
    }

    logIdentification('pick', {
      releaseId: String(result.id),
      via: extra.swap ? 'compare' : extra.flat ? 'list' : extra.rank != null ? 'finder' : 'other',
      rank: extra.rank ?? null,
      listSize: extra.listSize ?? null,
      runout: extra.runout || null,
      art: extra.art || null,
      hits: result._hits ?? null,
      terms: result._terms ?? null
    })
    // Switching from one picked pressing to another (from the comparison) keeps the form as it was before the
    // FIRST pick as the baseline, so "Not a match" still returns to it and nothing from the old pick lingers.
    const base = extra.swap && prePick ? prePick : null
    setPrePick(base
      ? { ...base, id: String(result.id), dupIds: (extra.dupIds || []).map(String) }
      : {
        id: String(result.id),
        dupIds: (extra.dupIds || []).map(String),
        title, artist, year, genre, label, pressingCountry, matrixNumber, catalogNumber, format, vinylColor, edition, pressingYear, barcode,
        imagePreviewUrl, discogsImageUrl, tracklist, credits, discogsMeta
      })
    setTitle(release.title || title)
    setArtist(release.artist || artist)
    setYear(release.year ? String(release.year) : year)
    if (release.genre) setGenre(release.genre)
    setLabel(release.label || label)
    setPressingCountry(release.pressingCountry || pressingCountry)
    // What the person read off their own record is kept; Discogs only fills an empty box.
    if (release.matrixNumber && !matrixNumber.trim() && !deadwax.trim()) setMatrixNumber(release.matrixNumber)
    // Pressing identification (only present once the lookup function is updated).
    if (release.catalogNumber) setCatalogNumber(release.catalogNumber)
    if (release.format) setFormat(release.format)
    if (release.vinylColor) setVinylColor(release.vinylColor)
    if (release.edition) setEdition(release.edition)
    if (release.pressingYear) setPressingYear(String(release.pressingYear))
    if (release.barcode) setBarcode(release.barcode)
    // Link to the exact Discogs release plus its styles and community counts.
    setDiscogsMeta({
      discogsReleaseId: release.discogsReleaseId || null,
      discogsMasterId: release.discogsMasterId || null,
      styles: release.styles || '',
      discogsHave: release.discogsHave ?? null,
      discogsWant: release.discogsWant ?? null,
      // 'verified' when the runout they typed matched this pressing's Discogs runout text.
      pressingStatus: extra.runout === 'match' ? 'verified' : 'confirmed'
    })

    if (release.coverImageUrl && !imageFile) {
      setImagePreviewUrl(release.coverImageUrl)
      setDiscogsImageUrl(release.coverImageUrl)
    }

    if (release.tracklist && release.tracklist.length > 0) {
      setTracklist(release.tracklist)
    }
    if (release.credits && release.credits.length > 0) {
      setCredits(release.credits)
    }
    // After a swap, anything the new pressing does not list goes back to the baseline instead of keeping the old pick's value.
    if (base) {
      if (!release.title) setTitle(base.title)
      if (!release.artist) setArtist(base.artist)
      if (!release.year) setYear(base.year)
      if (!release.label) setLabel(base.label)
      if (!release.pressingCountry) setPressingCountry(base.pressingCountry)
      if (!release.catalogNumber) setCatalogNumber(base.catalogNumber)
      if (!release.format) setFormat(base.format)
      if (!release.vinylColor) setVinylColor(base.vinylColor)
      if (!release.edition) setEdition(base.edition)
      if (!release.pressingYear) setPressingYear(base.pressingYear)
      if (!release.barcode) setBarcode(base.barcode)
      setMatrixNumber(release.matrixNumber && !base.matrixNumber.trim() && !deadwax.trim() ? release.matrixNumber : base.matrixNumber)
      if (!(release.tracklist && release.tracklist.length > 0)) setTracklist(base.tracklist)
      if (!(release.credits && release.credits.length > 0)) setCredits(base.credits)
    }

    if (discogsResults.length > 0 || versions.length > 0) {
      setSavedChoices({ results: discogsResults, versions, total: versionsTotal, hint: albumHint })
    }
    setDiscogsResults([])
    setVersions([])
  }

  // Applies a pressing picked from the reference catalog (test panel). Same effect as picking a Discogs pressing:
  // the form is snapshotted first so "Not a match" can put everything back.
  function applyReferencePressing(r) {
    setPrePick({
      id: String(r.discogs_release_id),
      dupIds: [],
      title, artist, year, genre, label, pressingCountry, matrixNumber, catalogNumber, format, vinylColor, edition, pressingYear, barcode,
      imagePreviewUrl, discogsImageUrl, tracklist, credits, discogsMeta
    })
    if (r.title) setTitle(r.title)
    if (r.artist) setArtist(r.artist)
    if (/^\d{4}$/.test(r.year_first_released || '')) setYear(String(r.year_first_released))
    if (r.genre && GENRE_OPTIONS.includes(r.genre)) setGenre(r.genre)
    if (r.label) setLabel(r.label)
    if (r.pressing_country) setPressingCountry(r.pressing_country)
    if (r.catalog_number) setCatalogNumber(r.catalog_number)
    if (r.format) setFormat(r.format)
    if (r.vinyl_color) setVinylColor(r.vinyl_color)
    if (r.edition) setEdition(r.edition)
    if (/^\d{4}$/.test(r.year_pressed || '')) setPressingYear(String(r.year_pressed))
    if (r.barcode) setBarcode(r.barcode)
    // What the person read off their own record is kept; the catalog only fills an empty box.
    const runout = [r.matrix_side_a, r.matrix_side_b].filter(Boolean).join(' / ')
    if (runout && !matrixNumber.trim() && !deadwax.trim()) setMatrixNumber(runout)
    setDiscogsMeta({
      discogsReleaseId: String(r.discogs_release_id),
      discogsMasterId: r.discogs_master_id ? String(r.discogs_master_id) : null,
      styles: r.style_1 || '',
      discogsHave: null,
      discogsWant: null,
      pressingStatus: 'confirmed'
    })
    setDiscogsResults([])
    setVersions([])
  }

  function rejectIds(ids) {
    logIdentification('reject', { ids: ids.map(String).slice(0, 10) })
    setRejectedIds((prev) => new Set([...prev, ...ids.map(String)]))
  }

  // "Not a match": the pressing that was just picked is ruled out for good, and the form goes back to
  // exactly what it held before the pick (the details Discogs filled in are removed again).
  function handleNotAMatch() {
    if (!prePick) return
    rejectIds([prePick.id, discogsMeta.discogsReleaseId, ...prePick.dupIds].filter(Boolean))
    setTitle(prePick.title)
    setArtist(prePick.artist)
    setYear(prePick.year)
    setGenre(prePick.genre)
    setLabel(prePick.label)
    setPressingCountry(prePick.pressingCountry)
    setMatrixNumber(prePick.matrixNumber)
    setCatalogNumber(prePick.catalogNumber)
    setFormat(prePick.format)
    setVinylColor(prePick.vinylColor)
    setEdition(prePick.edition)
    setPressingYear(prePick.pressingYear)
    setBarcode(prePick.barcode)
    setImagePreviewUrl(prePick.imagePreviewUrl)
    setDiscogsImageUrl(prePick.discogsImageUrl)
    setTracklist(prePick.tracklist)
    setCredits(prePick.credits)
    setDiscogsMeta(prePick.discogsMeta || {})
    setPrePick(null)
    if (savedChoices) handleBackToPressings()
  }

  // Brings the other pressings back. Everything already typed stays as it is.
  function handleBackToPressings() {
    if (!savedChoices) return
    setDiscogsResults(savedChoices.results)
    setVersions(savedChoices.versions)
    setVersionsTotal(savedChoices.total)
    if (savedChoices.hint) setAlbumHint(savedChoices.hint)
    setDiscogsError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()

    if (title.trim() === '' || artist.trim() === '') {
      return
    }

    // A copy number cannot be higher than the number of copies made.
    if (copyNumber && editionSize && Number(copyNumber) > Number(editionSize)) {
      setSubmitError(`Copy number ${copyNumber} is higher than the edition size of ${editionSize}. Check both numbers.`)
      return
    }

    // Already own this exact pressing? Say so before adding a second copy by accident.
    if (!editingAlbum) {
      const same = (a, b) => String(a || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === String(b || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
      const releaseId = discogsMeta.discogsReleaseId
      const dup = (existingAlbums || []).find((a) => {
        if (releaseId && a.discogsReleaseId && String(a.discogsReleaseId) === String(releaseId)) return true
        if (!same(a.title, title) || !same(a.artist, artist)) return false
        if (catalogNumber.trim() && a.catalogNumber && same(a.catalogNumber, catalogNumber)) return true
        return !!(matrixNumber.trim() && a.matrixNumber && same(a.matrixNumber, matrixNumber))
      })
      const dupKey = dup ? `${dup.id}|${releaseId || ''}|${catalogNumber}|${matrixNumber}` : ''
      if (dup && dupAck.current !== dupKey) {
        setDupWarning({ key: dupKey, what: [dup.title, dup.artist].filter(Boolean).join(' \u2014 '), detail: [dup.pressingYear || dup.year, dup.pressingCountry, dup.label, dup.catalogNumber].filter(Boolean).join(' \u00b7 ') })
        return
      }
    }
    setDupWarning(null)

    const albumData = {
      title: title,
      artist: artist,
      year: year.trim() === '' ? null : Number(year),
      genre: genre,
      subgenre: subgenre,
      isInCollection: true,
      imageFile: imageFile,
      existingImageUrl: editingAlbum ? editingAlbum.imageUrl : '',
      discogsImageUrl: discogsImageUrl,
      tracklist: tracklist,
      credits: credits,
      label: label,
      pressingCountry: pressingCountry,
      matrixNumber: matrixNumber,
      deadwax: deadwax,
      catalogNumber: catalogNumber,
      format: format,
      vinylColor: vinylColor,
      edition: edition,
      copyNumber: copyNumber ? Number(copyNumber) : null,
      editionSize: editionSize ? Number(editionSize) : null,
      pressingYear: pressingYear,
      barcode: barcode,
      notes: notes,
      sleeveCondition: sleeveCondition,
      mediaCondition: mediaCondition,
      specialTags: specialTags,
      ...discogsMeta
    }
    if (!editingAlbum && hasAcquisition(acquisition)) albumData.acquisition = acquisition

    setSaving(true)
    setSubmitError('')
    let result
    try {
      result = editingAlbum
        ? await onUpdateAlbum({ ...albumData, id: editingAlbum.id })
        : await onAddAlbum(albumData)
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : 'Unknown error' }
    }
    setSaving(false)

    // Only an explicit failure keeps the form open, so everything typed is still here to retry.
    if (result && result.ok === false) {
      setSubmitError(result.error || 'Something went wrong.')
      return
    }

    logIdentification('saved', {
      releaseId: discogsMeta.discogsReleaseId ? String(discogsMeta.discogsReleaseId) : null,
      status: discogsMeta.pressingStatus || null,
      editing: !!editingAlbum,
      label, catalogNumber, country: pressingCountry,
      etchings: String(deadwax || matrixNumber || '').slice(0, 200)
    })
    resetForm()
    if (!editingAlbum) {
      // Rapid add: confirm, clear, and put the cursor back in the title box for the next record.
      setJustAdded(`${albumData.title} by ${albumData.artist}`)
      setTimeout(() => {
        const el = formRef.current && formRef.current.querySelector('input[placeholder="Album title"]')
        if (el) el.focus()
      }, 50)
    }
  }

  function handleCancel() {
    resetForm()
    onCancelEdit()
  }

  function filterKey() {
    return [label, catalogNumber, pressingCountry, pressingYear].map((v) => String(v || '').trim().toLowerCase()).join('|')
  }
  // The effects below call the newest handlers, not the ones from the render that scheduled them.
  latest.current = { search: handleDiscogsSearch, more: handleLoadMore }

  // "Identify this pressing" from the shelf: open the album for editing and go straight to the Discogs search.
  const identifyId = editingAlbum && editingAlbum.__identify ? editingAlbum.id : null
  useEffect(() => {
    if (!identifyId) return undefined
    const t = setTimeout(() => { if (latest.current.search) latest.current.search() }, 400)
    return () => clearTimeout(t)
  }, [identifyId])

  // Results appear on their own: once a title and artist are in and the typing pauses, search Discogs.
  useEffect(() => {
    if (editingAlbum || discogsMeta.discogsReleaseId) return undefined
    const t = title.trim()
    const a = artist.trim()
    if (t.length < 2 || a.length < 2) return undefined
    if (pickedTitle === title && pickedArtist === artist) return undefined
    const key = `${t.toLowerCase()}|${a.toLowerCase()}|${discogsFormat}`
    if (key === lastAutoKey.current) return undefined
    const timer = setTimeout(() => {
      lastAutoKey.current = key
      latest.current.search()
    }, 900)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, artist, discogsFormat, editingAlbum, discogsMeta.discogsReleaseId, pickedTitle, pickedArtist])

  // Every detail typed narrows the list: when the label, catalog number, country or year change,
  // pull the matching pressings from Discogs and merge them in (the finder then filters to what fits).
  useEffect(() => {
    if (editingAlbum || discogsMeta.discogsReleaseId || versions.length === 0) return undefined
    const key = filterKey()
    if (key === lastFilterKey.current) return undefined
    const timer = setTimeout(() => {
      lastFilterKey.current = key
      if (key.replace(/\|/g, '') !== '') latest.current.more()
    }, 1100)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [label, catalogNumber, pressingCountry, pressingYear, versions.length, editingAlbum, discogsMeta.discogsReleaseId])

  const subgenreOptions = SUBGENRE_MAP[genre] || []
  // Once an album's pressings are loaded, suggest only labels and countries that exist for it.
  const albumLabels = [...new Set(versions.map((v) => v.label).filter(Boolean))]
  const albumCountries = [...new Set(versions.map((v) => v.country).filter(Boolean))]

  // An empty "add" form opens with photo-first entry points instead of a wall of empty boxes.
  // Fills only boxes that are still empty from what the photo reader found on the centre label, so what the
  // person typed is never overwritten. The pressing finder then ranks pressings by these details.
  // The printed year is a copyright year, so it is not used as the pressing year.
  function applyLabelRead(lbl) {
    if (!lbl) return { named: false, filled: [] }
    const filled = []
    if (lbl.artist && !artist.trim()) { setArtist(lbl.artist); filled.push(lbl.artist) }
    if (lbl.title && !title.trim()) { setTitle(lbl.title); filled.push(lbl.title) }
    if (lbl.labelName && !label.trim()) { setLabel(lbl.labelName); filled.push(`label ${lbl.labelName}`) }
    if (lbl.catalogNumber && !catalogNumber.trim()) { setCatalogNumber(lbl.catalogNumber); filled.push(`cat. no. ${lbl.catalogNumber}`) }
    if (lbl.country && !pressingCountry.trim()) { setPressingCountry(lbl.country); filled.push(lbl.country) }
    if (filled.length > 0) setScanNote(`Filled in from the label photo: ${filled.join(', ')}. Check them against your record.`)
    return { named: !!((lbl.artist || artist.trim()) && (lbl.title || title.trim())), filled }
  }

  const showStart = !editingAlbum && !title.trim() && !artist.trim() && !barcode.trim() && versions.length === 0 && discogsResults.length === 0 && !discogsMeta.discogsReleaseId && !justAdded
  const canSearch = !!(title.trim() || artist.trim() || barcode.trim())
  const photoBtn = 'bg-transparent border border-border text-text px-3 py-2 rounded font-sans text-sm cursor-pointer hover:border-accent hover:text-accent'

  // One "Scan barcode" button. With capture="environment" a phone opens the camera and never offers
  // the photo library, and without it the phone shows its normal picker, so there are two hidden
  // inputs behind a small choice. They stay mounted so the chosen photo is never lost.
  const barcodeControl = (
    <div className="relative">
      <button type="button" onClick={() => setBarcodeMenu((v) => !v)} disabled={scanning} aria-expanded={barcodeMenu} className={`${photoBtn} ${scanning ? 'opacity-60' : ''}`}>
        {scanning ? 'Reading barcode...' : 'Scan barcode'}
      </button>
      <div className={`${barcodeMenu ? 'flex' : 'hidden'} absolute z-10 top-full left-0 mt-1 w-52 flex-col bg-surface border border-border-strong shadow-lg font-sans`}>
        <label className="px-4 py-3 text-sm text-text cursor-pointer hover:bg-bg border-b border-border">
          Take a photo
          <input type="file" accept="image/*" capture="environment" onChange={(e) => { handleBarcodePhoto(e); setBarcodeMenu(false) }} className="hidden" />
        </label>
        <label className="px-4 py-3 text-sm text-text cursor-pointer hover:bg-bg">
          Choose from my photos
          <input type="file" accept="image/*" onChange={(e) => { handleBarcodePhoto(e); setBarcodeMenu(false) }} className="hidden" aria-label="Upload a photo of a barcode from your photo library" />
        </label>
      </div>
    </div>
  )

  return (
    <form ref={formRef} className="mb-6" onSubmit={handleSubmit}>
      {/* One photo reader for the whole form, always mounted in the same place, so what it read (each etching, its
          percentage, the editable fields) stays on screen after the search results appear. */}
      <div className={showStart ? 'border border-border rounded p-4 mb-3 bg-surface font-sans' : 'mb-2 font-sans'}>
        {showStart && <p className="m-0 mb-1 text-sm font-semibold text-text">Start with a photo</p>}
        {showStart && <p className="m-0 mb-3 text-xs text-text-muted">The barcode on the sleeve, or the etching in the blank groove area, usually finds the exact pressing for you.</p>}
        <div className="flex flex-wrap items-center gap-3">
          {showStart && barcodeControl}
          <RunoutPhotoButton
            onEdit={(t) => { setDeadwax(t); setMatrixNumber(t) }}
            onText={(t, lines, extras) => {
              setDeadwax(t)
              setMatrixNumber(t)
              logIdentification(extras?.edited ? 'etchings_edited' : 'read', summarizeRead(lines, extras))
              const { named } = applyLabelRead(extras?.label)
              // With an artist and title from the label, the normal search runs on them and the runout only ranks results.
              // Otherwise the etchings (and the label's catalogue number) find the pressing.
              if (!named && !title.trim() && lines[0]) searchByEtchings(lines, lines.length, labelContext(extras?.label))
            }}
          />
        </div>
        {showStart && <p className="m-0 mt-3 text-xs text-text-faint">Or type a title and artist below.</p>}
      </div>
      <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
        <SmartField
          field="title"
          placeholder="Album title"
          value={title}
          onChange={(v) => { setTitle(v); if (justAdded) setJustAdded('') }}
          otherValue={artist}
          otherPicked={pickedArtist !== '' && artist === pickedArtist}
          localSuggestions={existingTitles}
          onPickAlbum={handlePickAlbum}
        />
        <SmartField
          field="artist"
          placeholder="Artist"
          value={artist}
          onChange={setArtist}
          otherValue={title}
          otherPicked={pickedTitle !== '' && title === pickedTitle}
          localSuggestions={existingArtists}
          onPickAlbum={handlePickAlbum}
          onPickArtist={(it) => {
            setArtist(it.artist)
            setPickedArtist(it.artist)
            if (it.masterId && it.title) handlePickAlbum({ ...it, kind: 'album' })
          }}
        />
        <input
          type="number"
          placeholder="Year"
          value={year}
          onChange={(event) => setYear(event.target.value)}
          className={inputClass}
        />
        <select
          value={discogsFormat}
          onChange={(event) => setDiscogsFormat(event.target.value)}
          className={selectClass}
          title="Search Discogs for this format"
          aria-label="Search Discogs for this format"
        >
          <option value="Vinyl">Vinyl</option>
          <option value="">All formats</option>
          <option value="CD">CD</option>
          <option value="Cassette">Cassette</option>
        </select>
        {canSearch && (
          <button
            type="button"
            onClick={handleDiscogsSearch}
            disabled={discogsSearching}
            className="bg-transparent border border-border text-text-muted px-3 py-2 rounded font-sans text-sm cursor-pointer hover:border-accent hover:text-accent disabled:opacity-60"
          >
            {discogsSearching ? 'Searching...' : 'Search again'}
          </button>
        )}
        {!showStart && barcodeControl}
      </div>

      {!editingAlbum && !discogsMeta.discogsReleaseId && (
        <ReferenceLookup
          artist={artist}
          title={title}
          catalogNumber={catalogNumber}
          barcode={barcode}
          runout={deadwax || matrixNumber}
          onApply={applyReferencePressing}
        />
      )}

      {!editingAlbum && !discogsMeta.discogsReleaseId && versions.length === 0 && discogsResults.length === 0 && !discogsSearching && (
        <p className="font-sans text-xs text-text-faint mb-2">Pressings from Discogs appear as soon as you enter a title and artist.</p>
      )}

      {justAdded && (
        <p role="status" className="font-sans text-xs text-accent mb-2">✓ Added {justAdded} to your shelf. Ready for the next one.</p>
      )}

      {scanNote && (
        <div className="font-sans text-xs text-text-muted mb-2">
          <span>{scanNote}</span>
          {searchDetail && discogsResults.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer text-accent">How this was searched</summary>
              <p className="m-0 mt-1 max-w-xl">{searchDetail}</p>
            </details>
          )}
        </div>
      )}

      {discogsError && (
        <p className="font-sans text-xs text-text-muted mb-2">{discogsError}</p>
      )}

      {(tracklist || credits) && (
        <p className="font-sans text-xs text-accent mb-2">
          ✓ {tracklist ? `${tracklist.length} track${tracklist.length === 1 ? '' : 's'}` : ''}
          {tracklist && credits ? ' · ' : ''}
          {credits ? `${credits.length} credit${credits.length === 1 ? '' : 's'}` : ''} captured from Discogs
        </p>
      )}

      {discogsMeta.discogsReleaseId && (
        <SelectedPressingPreview
          key={discogsMeta.discogsReleaseId}
          releaseId={discogsMeta.discogsReleaseId}
          details={{ label, catno: catalogNumber, year: pressingYear, country: pressingCountry, format, edition, vinylColor }}
        />
      )}

      {prePick && discogsMeta.discogsReleaseId && (
        <div className="mb-3 flex flex-wrap items-center gap-3 font-sans">
          <button
            type="button"
            onClick={handleNotAMatch}
            className="text-sm text-text bg-surface border border-border-strong rounded px-3 py-2 cursor-pointer hover:border-accent"
          >
            ✕ Not a match — remove it
          </button>
          {savedChoices && discogsResults.length === 0 && versions.length === 0 && (
            <button type="button" onClick={handleBackToPressings} className="text-[13px] text-text-muted bg-transparent border-0 p-0 underline cursor-pointer">
              Browse the other pressings (keeps this one chosen)
            </button>
          )}
        </div>
      )}
      {!prePick && savedChoices && discogsResults.length === 0 && versions.length === 0 && (
        <div className="mb-3">
          <button
            type="button"
            onClick={handleBackToPressings}
            className="font-sans text-sm text-accent bg-transparent border border-border rounded px-3 py-2 cursor-pointer hover:border-accent"
          >
            ← Back to the other pressings
          </button>
        </div>
      )}

      {(() => {
        if (!discogsMeta.discogsReleaseId || !savedChoices || discogsResults.length > 0 || versions.length > 0) return null
        const seen = new Set()
        const pool = [...(savedChoices.results || []), ...(savedChoices.versions || [])].filter((c) => {
          const id = String(c.id)
          if (seen.has(id) || (rejectedIds.has(id) && id !== String(discogsMeta.discogsReleaseId))) return false
          seen.add(id)
          return true
        })
        if (pool.filter((c) => String(c.id) !== String(discogsMeta.discogsReleaseId)).length === 0) return null
        const compareEntered = {
          label: prePick ? prePick.label : label,
          catno: prePick ? prePick.catalogNumber : catalogNumber,
          country: prePick ? prePick.pressingCountry : pressingCountry,
          year: prePick ? prePick.pressingYear : pressingYear,
          edition: prePick ? prePick.edition : edition,
          runout: deadwax || (prePick ? prePick.matrixNumber : matrixNumber)
        }
        return (
          <div className="mb-3 font-sans">
            <button
              type="button"
              onClick={() => setCompareOpen((o) => !o)}
              className="text-sm text-text bg-surface border border-border-strong rounded px-3 py-2 cursor-pointer hover:border-accent"
            >
              {compareOpen ? 'Hide the comparison' : 'Compare with other pressings'}
            </button>
            {compareOpen && (
              <PressingCompare
                pool={pool}
                selectedId={discogsMeta.discogsReleaseId}
                selectedDetails={{ label, catno: catalogNumber, year: pressingYear, country: pressingCountry, format, title }}
                entered={compareEntered}
                loadingId={discogsLoadingId}
                onPick={(c) => handleSelectRelease(c, { swap: true })}
                onReject={rejectIds}
              />
            )}
          </div>
        )
      })()}

      {rejectedIds.size > 0 && (versions.length > 0 || discogsResults.length > 0) && (
        <p className="m-0 mb-2 font-sans text-[12px] text-text-muted">
          {rejectedIds.size} pressing{rejectedIds.size === 1 ? '' : 's'} ruled out as not a match.{' '}
          <button type="button" onClick={() => setRejectedIds(new Set())} className="text-accent bg-transparent border-0 p-0 underline cursor-pointer text-[12px]">Show them again</button>
        </p>
      )}

      {discogsResults.length > 0 && versions.length === 0 && (
        <div className="flex flex-col gap-1.5 mb-3 max-w-xl max-h-80 overflow-y-auto">
          {discogsResults.filter((r) => !rejectedIds.has(String(r.id))).map((result, idx, arr) => (
            <button
              key={result.id}
              type="button"
              onClick={() => handleSelectRelease(result, { flat: true, rank: idx + 1, listSize: arr.length })}
              disabled={discogsLoadingId === result.id}
              className="flex items-center gap-3 bg-surface border border-border rounded px-3 py-2 text-left cursor-pointer hover:border-accent disabled:opacity-60"
            >
              <img
                src={result.thumb || "https://placehold.co/40x40/1c1a15/a8a29a?text=%20"}
                alt=""
                className="w-10 h-10 object-cover rounded flex-shrink-0"
              />
              <span className="font-sans text-sm text-text flex-1">
                {result.title}
                <span className="text-text-muted text-xs block">
                  {[result.year, result.format, result.country].filter(Boolean).join(' · ')}
                </span>
                {result._why && result._why.length > 0 ? (
                  <span className={`block mt-0.5 text-[11px] ${result._catMatch ? 'text-[#4f7a56]' : 'text-text-faint'}`}>
                    Matches your {result._why.join(', ')}
                  </span>
                ) : null}
                {!(result._why && result._why.length > 0) && result._terms > 1 && (
                  <span className={`block mt-0.5 text-[11px] ${result._hits === result._terms ? 'text-[#4f7a56]' : 'text-text-faint'}`}>
                    Lists {result._hits} of your {result._terms} etchings
                  </span>
                )}
              </span>
              {discogsLoadingId === result.id && (
                <span className="text-text-muted text-xs">Loading...</span>
              )}

            </button>
          ))}
        </div>
      )}

      {versions.length > 0 && versions.every((v) => rejectedIds.has(String(v.id))) && (
        <p className="m-0 mb-3 font-sans text-sm text-text-muted">You have ruled out every pressing listed. Use Show them again above, or search Discogs with different details.</p>
      )}
      {versions.some((v) => !rejectedIds.has(String(v.id))) && (
        <PressingFinder
          key={albumHint?.masterId || 'finder'}
          candidates={versions.filter((v) => !rejectedIds.has(String(v.id)))}
          onReject={rejectIds}
          barcode={barcode}
          total={versionsTotal}
          entered={{ label, catno: catalogNumber, country: pressingCountry, year: pressingYear, edition, runout: deadwax || matrixNumber }}
          onLoadMore={(label.trim() || catalogNumber.trim() || pressingCountry.trim() || pressingYear) ? handleLoadMore : null}
          loadingId={discogsLoadingId}
          onPick={handleSelectRelease}
          onCantTell={handleCantTell}
          wantMode={wantMode}
        />
      )}

      {(() => {
        const hasPick = !!discogsMeta.discogsReleaseId
        const needsGenre = !genre && title.trim() !== '' && artist.trim() !== ''
        return (
          <>
            {!editingAlbum && (
              <button
                type="button"
                onClick={() => setDetailsOpen(!detailsOpen)}
                aria-expanded={detailsOpen}
                className="font-sans text-sm text-accent bg-transparent border-0 p-0 mb-2.5 cursor-pointer underline"
              >
                {detailsOpen
                  ? 'Hide pressing details'
                  : hasPick
                    ? 'Edit pressing details'
                    : 'Know the label or catalog number? Add pressing details'}
              </button>
            )}
            {needsGenre && !detailsOpen && (
      <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
        <SelectWithCustom
          placeholder="Genre"
          value={genre}
          onChange={handleGenreChange}
          options={GENRE_OPTIONS}
        />
        <SelectWithCustom
          placeholder={genre ? 'Subgenre' : 'Pick a genre first'}
          value={subgenre}
          onChange={setSubgenre}
          options={subgenreOptions}
        />
      </div>
            )}
            {detailsOpen && (
              <div className="border-l-2 border-border pl-3 mb-2.5">
      <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
        <SelectWithCustom
          placeholder="Genre"
          value={genre}
          onChange={handleGenreChange}
          options={GENRE_OPTIONS}
        />
        <SelectWithCustom
          placeholder={genre ? 'Subgenre' : 'Pick a genre first'}
          value={subgenre}
          onChange={setSubgenre}
          options={subgenreOptions}
        />
      </div>
      <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
        <AutocompleteInput
          placeholder="Label"
          value={label}
          onChange={setLabel}
          suggestions={albumLabels.length ? albumLabels : withVocab(existingLabels, VOCAB_LABELS)}
        />
        <AutocompleteInput
          placeholder="Pressing country"
          value={pressingCountry}
          onChange={setPressingCountry}
          suggestions={albumCountries.length ? albumCountries : withVocab(existingPressingCountries, VOCAB_COUNTRIES)}
        />
        {/* Matrix number and deadwax / runout are the same etching, so there is one box; both are saved. */}
        <input
          type="text"
          placeholder="Matrix / runout (etched in the vinyl)"
          value={deadwax || matrixNumber}
          onChange={(event) => { setDeadwax(event.target.value); setMatrixNumber(event.target.value) }}
          className={`${inputClass} w-72`}
        />
      </div>
      <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
        <input type="text" placeholder="Catalog number (e.g. MFSL 1-301)" value={catalogNumber} onChange={(event) => setCatalogNumber(event.target.value)} className={inputClass} />
        <select value={format} onChange={(event) => setFormat(event.target.value)} className={selectClass}>
          <option value="">Format</option>
          {['LP, 12"', '2xLP', '3xLP+', 'EP, 12"', 'Single, 7"', 'Single, 12"', '10"', 'Box set', 'Picture disc', 'Other'].map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <AutocompleteInput placeholder="Vinyl color (e.g. Blue, Black)" value={vinylColor} onChange={setVinylColor} suggestions={VOCAB_COLOURS} />
        <input type="text" placeholder="Edition (e.g. First press, 180g, Limited)" value={edition} onChange={(event) => setEdition(event.target.value)} className={inputClass} />
        <input type="number" placeholder="Pressing year" value={pressingYear} onChange={(event) => setPressingYear(event.target.value)} className={`${inputClass} w-32`} />
        <input type="text" placeholder="Barcode" value={barcode} onChange={(event) => setBarcode(event.target.value)} className={inputClass} />
      </div>
      <div className="mb-2.5">
        <textarea placeholder="Notes about this pressing (seller notes, flaws, what makes it identifiable)" value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} className={`${inputClass} w-full resize-none`} />
      </div>
              </div>
            )}
          </>
        )
      })()}
      <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
        <select
          value={sleeveCondition}
          onChange={(event) => setSleeveCondition(event.target.value)}
          className={selectClass}
        >
          {CONDITION_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {wantMode ? (option.value === '' ? 'Sleeve wanted: any condition' : option.value === 'M' ? 'Sleeve wanted: Mint (M) only' : `Sleeve wanted: ${option.label} or better`) : `Sleeve: ${option.label}`}
            </option>
          ))}
        </select>
        <select
          value={mediaCondition}
          onChange={(event) => setMediaCondition(event.target.value)}
          className={selectClass}
        >
          {CONDITION_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {wantMode ? (option.value === '' ? 'Media wanted: any condition' : option.value === 'M' ? 'Media wanted: Mint (M) only' : `Media wanted: ${option.label} or better`) : `Media: ${option.label}`}
            </option>
          ))}
        </select>
      </div>
      {!editingAlbum && (
        <>
          <button
            type="button"
            onClick={() => setAcquisitionOpen((v) => !v)}
            aria-expanded={acquisitionOpen}
            className="block font-sans text-sm text-text-muted bg-transparent border-0 p-0 mb-2.5 cursor-pointer underline"
          >
            {acquisitionOpen ? 'Hide purchase details' : `Add purchase details (optional)${hasAcquisition(acquisition) ? ' \u00b7 added' : ''}`}
          </button>
          {acquisitionOpen && <AcquisitionFields value={acquisition} onChange={setAcquisition} />}
        </>
      )}
      <button
        type="button"
        onClick={() => setPurchaseOpen(!purchaseOpen)}
        aria-expanded={purchaseOpen}
        className="font-sans text-sm text-text-muted bg-transparent border-0 p-0 mb-2.5 cursor-pointer underline"
      >
        {purchaseOpen ? 'Hide special tags and numbering' : `Special tags and numbered copy (optional)${specialTags.length ? ` \u00b7 ${specialTags.length} tag${specialTags.length === 1 ? '' : 's'}` : ''}${copyNumber ? ' \u00b7 numbered' : ''}`}
      </button>
      {purchaseOpen && (
        <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
          <SpecialTagsInput selectedTags={specialTags} onChange={setSpecialTags} />
        <div className="flex items-center gap-1.5">
          <span className="text-sm text-text-muted">Numbered copy</span>
          <input type="number" min="1" placeholder="No." aria-label="Copy number" value={copyNumber} onChange={(event) => setCopyNumber(event.target.value)} className={`${inputClass} w-20`} />
          <span className="text-sm text-text-muted">of</span>
          <input type="number" min="1" placeholder="Made" aria-label="Number of copies in the edition" value={editionSize} onChange={(event) => setEditionSize(event.target.value)} className={`${inputClass} w-24`} />
        </div>
        </div>
      )}
      <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
        {/* The Discogs cover is used automatically; the picker only shows when there is no cover yet or the person asks for it. */}
        {imagePreviewUrl && !imageFile && !ownCoverOpen ? (
          <>
            <img src={imagePreviewUrl} alt="Cover" className="w-10 h-10 object-cover rounded" />
            <button type="button" onClick={() => setOwnCoverOpen(true)} className="font-sans text-sm text-text-muted bg-transparent border-0 p-0 cursor-pointer underline">Use my own cover photo</button>
          </>
        ) : (
          <>
            <label className={`${photoBtn}`}>
              {imageFile ? 'Change cover photo' : 'Add a cover photo'}
              <input type="file" accept="image/*" onChange={handleFileChange} aria-label="Cover photo" className="hidden" />
            </label>
            {imageFile && <span className="font-sans text-xs text-text-muted truncate max-w-[180px]">{imageFile.name}</span>}
            {imagePreviewUrl && (
              <img src={imagePreviewUrl} alt="Preview" className="w-10 h-10 object-cover rounded" />
            )}
          </>
        )}
      </div>
      <div className="flex gap-2.5 items-center mb-2.5 flex-wrap">
        <button
          type="submit"
          disabled={saving}
          className="bg-accent text-bg border-0 px-4 py-2 rounded font-sans text-sm cursor-pointer disabled:opacity-60"
        >
          {saving ? 'Saving...' : editingAlbum ? 'Save changes' : 'Add to shelf'}
        </button>
        <button
          type="button"
          onClick={handleCancel}
          className="bg-transparent border border-border text-text-muted px-4 py-2 rounded font-sans text-sm cursor-pointer"
        >
          Cancel
        </button>
      </div>
      {dupWarning && (
        <div role="alert" className="font-sans text-sm border border-[#b7791f] rounded p-3 mt-1 mb-2 bg-bg">
          <p className="m-0 font-semibold text-text">You already have this pressing</p>
          <p className="m-0 mt-0.5 text-text-muted">{dupWarning.what}{dupWarning.detail ? ` (${dupWarning.detail})` : ''}. Add it again as a second copy?</p>
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              onClick={() => { dupAck.current = dupWarning.key; setDupWarning(null); if (formRef.current) formRef.current.requestSubmit() }}
              className="bg-accent text-bg border-0 px-3 py-1.5 rounded text-sm cursor-pointer"
            >
              Add second copy
            </button>
            <button type="button" onClick={() => setDupWarning(null)} className="bg-transparent border border-border text-text-muted px-3 py-1.5 rounded text-sm cursor-pointer">
              Cancel
            </button>
          </div>
        </div>
      )}
      {submitError && (
        <p role="alert" className="font-sans text-sm text-[#b7791f] mt-1 mb-2">
          Couldn&rsquo;t save this album: {submitError} Everything you entered is still here, so you can try again.
        </p>
      )}
    </form>
  )
}

export default AddAlbumForm
