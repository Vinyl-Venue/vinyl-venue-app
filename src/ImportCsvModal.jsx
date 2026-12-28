import { useState } from 'react'
import Papa from 'papaparse'
import { FIELD_OPTIONS, TEMPLATE_HEADINGS, TEMPLATE_EXAMPLE, guessMapping, rowToImportedAlbum } from './csvImportFields'
import { supabase } from './supabaseClient'
import { pressingExtrasToRow } from './profile/profileData'

function ImportCsvModal({ onImport, onUpdate, onClose, onListingsCreated }) {
  const [rows, setRows] = useState(null)
  const [headers, setHeaders] = useState([])
  const [mapping, setMapping] = useState({})
  const [isUpdateMode, setIsUpdateMode] = useState(false)
  const [isTemplate, setIsTemplate] = useState(false)
  const [importing, setImporting] = useState(false)
  const [progress, setProgress] = useState('')
  const [resultSummary, setResultSummary] = useState(null)

  function downloadTemplate() {
    const q = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
    const csv = '\uFEFF' + TEMPLATE_HEADINGS.join(',') + '\n' + TEMPLATE_HEADINGS.map((h) => q(TEMPLATE_EXAMPLE[h])).join(',') + '\n'
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'vinyl-venue-import-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  function handleFileSelect(event) {
    const file = event.target.files[0]
    if (!file) return

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: function (results) {
        applyParsedData(results.meta.fields, results.data)
      }
    })
  }

  function applyParsedData(fields, data) {
    setHeaders(fields)
    setRows(data)
    setResultSummary(null)

    // Export Shelf always includes an "id" column — nothing else in the
    // normal add-new flow would have a column literally named that, so
    // its presence is a reliable signal this file came from Vinyl Venue's
    // own export rather than some other collection-tracking tool. If a
    // hand-crafted CSV happens to include an "id" column with values that
    // don't correspond to real album ids, those rows just get skipped and
    // counted at update time (see handleUpdateFromCsv) rather than
    // silently corrupting anything.
    if (fields.includes('id')) {
      setIsUpdateMode(true)
      return
    }

    setIsUpdateMode(false)
    // A file that uses only the standard template headings needs no matching at all.
    const norm = (h) => String(h).toLowerCase().trim()
    const known = new Set(TEMPLATE_HEADINGS)
    const templateFile = fields.length > 0 && fields.every((f) => known.has(norm(f))) && fields.some((f) => norm(f) === 'artist') && fields.some((f) => norm(f) === 'title')
    setIsTemplate(templateFile)
    const guessedMapping = guessMapping(templateFile ? fields.map(norm) : fields)
    setMapping(templateFile ? Object.fromEntries(fields.map((f) => [f, guessedMapping[norm(f)]]).filter(([, v]) => v)) : guessedMapping)
  }

  function handleMappingChange(header, field) {
    setMapping({ ...mapping, [header]: field })
  }

  async function handleImport() {
    setImporting(true)

    const parsed = rows
      .map((row) => rowToImportedAlbum(row, mapping))
      .filter((album) => album.title && album.artist)
    const albumsToImport = parsed

    const inserted = await onImport(albumsToImport, (done, total) => setProgress(`Saving albums ${done.toLocaleString()} of ${total.toLocaleString()}...`))
    const importError = inserted?.error || ''

    // Rows with a price and a listing type are put up for sale straight after the albums are added.
    // The albums come back in the order they were sent, so each listing is matched by position.
    let listed = 0
    let listError = ''
    const listingRows = []
    const { data: userData } = await supabase.auth.getUser()
    const userId = userData?.user?.id
    parsed.forEach((item, i) => {
      const album = inserted?.[i]
      if (!item.listing || !album || !userId) return
      const isAuction = item.listing.type === 'auction'
      const wantsTrade = item.listing.type === 'trade' || item.listing.type === 'fixed_or_trade'
      const ends = new Date()
      ends.setDate(ends.getDate() + 7)
      listingRows.push({
        album_id: album.id,
        user_id: userId,
        price: item.listing.price,
        listing_type: item.listing.type,
        trade_preference: wantsTrade ? (item.listing.tradePreference || 'Open to offers') : null,
        starts_at: null,
        ends_at: isAuction ? ends.toISOString() : null,
        status: 'active',
        title: album.title,
        artist: album.artist,
        year: album.year,
        genre: album.genre,
        image_url: album.imageUrl,
        sleeve_condition: album.sleeveCondition,
        media_condition: album.mediaCondition,
        label: album.label,
        pressing_country: album.pressingCountry,
        ...pressingExtrasToRow({ ...item, ...album }),
        ...(item.matrixNumber ? { matrix_number: item.matrixNumber } : {}),
        ...(item.deadwax ? { deadwax: item.deadwax } : {})
      })
    })
    // Listings are also created 200 at a time, for the same reason as the albums.
    for (let i = 0; i < listingRows.length; i += 200) {
      setProgress(`Creating listings ${Math.min(i + 200, listingRows.length).toLocaleString()} of ${listingRows.length.toLocaleString()}...`)
      const { error } = await supabase.from('listings').insert(listingRows.slice(i, i + 200))
      if (error) { listError = error.message; break }
      listed += Math.min(200, listingRows.length - i)
    }
    if (listed > 0 && onListingsCreated) await onListingsCreated()

    setResultSummary({
      type: 'import',
      count: inserted?.length ?? 0,
      total: albumsToImport.length,
      importError,
      listed,
      noPrice: parsed.filter((p) => p.listingSkipped).length,
      listError
    })
    setProgress('')
    setImporting(false)
  }

  async function handleUpdate() {
    setImporting(true)
    const summary = await onUpdate(rows)
    setResultSummary({ type: 'update', ...summary })
    setImporting(false)
  }

  function handleChooseDifferentFile() {
    setRows(null)
    setHeaders([])
    setMapping({})
    setIsUpdateMode(false)
    setIsTemplate(false)
    setResultSummary(null)
  }

  const isTitleMapped = Object.values(mapping).includes('title')
  const isArtistMapped = Object.values(mapping).includes('artist')

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50" onClick={onClose}>
      <div
        className="bg-surface border border-border rounded-lg p-6 max-w-xl w-11/12 relative"
        onClick={(event) => event.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-3 right-3 bg-transparent border-0 text-text-muted text-2xl cursor-pointer">×</button>
        <h2 className="text-2xl m-0 mb-4">{isUpdateMode && rows ? 'Update from Export' : 'Import from CSV'}</h2>

        {resultSummary !== null ? (
          <div className="font-sans text-sm text-center">
            {resultSummary.type === 'import' ? (
              resultSummary.importError || resultSummary.count < resultSummary.total ? (
                <>
                  <p className="text-[#d97757] mb-1">
                    Only {resultSummary.count.toLocaleString()} of {resultSummary.total.toLocaleString()} albums could be saved.
                    {resultSummary.importError && ` The database said: ${resultSummary.importError}`}
                  </p>
                  <p className="text-text-muted mb-1">
                    The first {resultSummary.count.toLocaleString()} rows of the file are on your shelf. To finish, remove those rows from the file and import it again.
                    {resultSummary.listed > 0 && ` ${resultSummary.listed.toLocaleString()} listed for sale or trade.`}
                  </p>
                </>
              ) : (
                <p className="text-accent">
                  Imported {resultSummary.count.toLocaleString()} album{resultSummary.count === 1 ? '' : 's'}!
                  {resultSummary.listed > 0 && ` ${resultSummary.listed.toLocaleString()} listed for sale or trade.`}
                </p>
              )
            ) : null}
            {resultSummary.type === 'import' && resultSummary.noPrice > 0 && (
              <p className="text-[#d97757] mb-1">{resultSummary.noPrice} row{resultSummary.noPrice === 1 ? '' : 's'} had a listing type but no valid price, so {resultSummary.noPrice === 1 ? 'it was' : 'they were'} added to the shelf without a listing.</p>
            )}
            {resultSummary.type === 'import' && resultSummary.listError && (
              <p className="text-[#d97757] mb-1">The albums were added, but the listings could not be created: {resultSummary.listError}</p>
            )}
            {resultSummary.type === 'import' ? (
              <></>
            ) : (
              <>
                <p className="text-accent mb-1">
                  Updated {resultSummary.updated} album{resultSummary.updated === 1 ? '' : 's'}.
                </p>
                {resultSummary.listingsChanged > 0 && (
                  <p className="text-text-muted mb-1">
                    {resultSummary.listingsChanged} listing{resultSummary.listingsChanged === 1 ? '' : 's'} created, updated, or cancelled.
                  </p>
                )}
                {resultSummary.skipped > 0 && (
                  <p className="text-[#d97757]">
                    {resultSummary.skipped} row{resultSummary.skipped === 1 ? '' : 's'} skipped — no matching album id found.
                  </p>
                )}
              </>
            )}
          </div>
        ) : !rows ? (
          <>
            <p className="text-text-muted font-sans text-sm mb-3">
              Upload a CSV — either a file exported from Vinyl Venue (to bulk-update
              condition, listing status, price, etc.) or any other CSV to add new albums.
            </p>
            <button
              onClick={downloadTemplate}
              className="bg-transparent border border-border text-text px-3 py-1.5 rounded font-sans text-sm cursor-pointer mb-3"
            >
              Download the import template (CSV)
            </button>
            <p className="text-text-muted font-sans text-xs mb-3">
              The template has one column per detail (each matrix side, style and tag has its own column) and one example row. Files that use its headings import with no matching to do.
            </p>
            <input
              type="file"
              accept=".csv"
              onChange={handleFileSelect}
              className="text-text-muted font-sans text-sm"
            />
          </>
        ) : isUpdateMode ? (
          <>
            <p className="text-text-muted font-sans text-sm mb-3">
              This looks like a file exported from Vinyl Venue — found {rows.length} row{rows.length === 1 ? '' : 's'}.
              Each row updates the matching album's details and listing status/price. Rows
              without a valid, matching id are skipped rather than added as new albums.
            </p>
            <button
              onClick={handleUpdate}
              disabled={importing}
              className="w-full bg-accent text-bg border-0 px-4 py-2 rounded font-sans text-sm cursor-pointer disabled:opacity-50 mb-2"
            >
              {importing ? 'Updating...' : `Update ${rows.length} row${rows.length === 1 ? '' : 's'}`}
            </button>
            <button
              onClick={handleChooseDifferentFile}
              disabled={importing}
              className="w-full bg-transparent border border-border text-text-muted px-4 py-2 rounded font-sans text-sm cursor-pointer"
            >
              Choose different file
            </button>
          </>
        ) : isTemplate ? (
          <>
            <p className="text-accent font-sans text-sm mb-2">Import template recognised: {rows.length} row{rows.length === 1 ? '' : 's'}.</p>
            <p className="text-text-muted font-sans text-sm mb-4">
              Every column matches a Vinyl Venue field automatically. Blank cells are left blank, and each album is added without those details. Rows with a price and a listing type are also listed for sale or trade.
            </p>
            <button
              onClick={handleImport}
              disabled={importing}
              className="w-full bg-accent text-bg border-0 px-4 py-2 rounded font-sans text-sm cursor-pointer disabled:opacity-50 mb-2"
            >
              {importing ? (progress || 'Importing...') : `Import ${rows.length} album${rows.length === 1 ? '' : 's'}`}
            </button>
            <button
              onClick={handleChooseDifferentFile}
              disabled={importing}
              className="w-full bg-transparent border border-border text-text-muted px-4 py-2 rounded font-sans text-sm cursor-pointer"
            >
              Choose different file
            </button>
          </>
        ) : (
          <>
            <p className="text-text-muted font-sans text-sm mb-3">
              Found {rows.length} rows. {headers.filter((h) => mapping[h]).length} of {headers.length} columns were matched automatically. Check the rest below, and match each column to a field (or skip it). Conditions are converted to M / NM / VG+ / VG / G+ / F/P, and a combined label + catalog column is split for you:
            </p>
            <div className="my-4 max-h-80 overflow-y-auto flex flex-col gap-2">
              {headers.map((header) => (
                <div key={header} className="flex justify-between items-center gap-3">
                  <span className="font-sans text-sm text-text flex-1">{header}</span>
                  <select
                    value={mapping[header] || ''}
                    onChange={(event) => handleMappingChange(header, event.target.value)}
                    className="bg-bg border border-border text-text px-2.5 py-1.5 rounded font-sans text-sm"
                  >
                    {FIELD_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {(!isTitleMapped || !isArtistMapped) && (
              <p className="text-[#d97757] text-sm m-0 mb-3">Please map at least Title and Artist before importing.</p>
            )}
            <button
              onClick={handleImport}
              disabled={!isTitleMapped || !isArtistMapped || importing}
              className="w-full bg-accent text-bg border-0 px-4 py-2 rounded font-sans text-sm cursor-pointer disabled:opacity-50"
            >
              {importing ? (progress || 'Importing...') : `Import ${rows.length} albums`}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export default ImportCsvModal