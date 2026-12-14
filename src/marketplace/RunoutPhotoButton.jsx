import { useState } from 'react'
import { readRunoutFromPhoto } from '../readRunout'

// "Read from a photo" for the runout box. The text it finds is handed to onText so the
// collector can check and fix it; nothing is saved from here.
function RunoutPhotoButton({ onText, className = '' }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  async function handleFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setNote('')
    setError('')
    const result = await readRunoutFromPhoto(file)
    setBusy(false)
    if (result.error) { setError(result.error); return }
    if (result.lines.length === 0) {
      setError(result.note || "Couldn't read any etching in that photo. Tilt the record so the light rakes across the dead wax and try again.")
      return
    }
    const text = result.lines.map((l) => l.text).join(' / ')
    setNote(`Read: ${text}.${result.note ? ` ${result.note}.` : ''} Check each character against your record and fix anything wrong; ? marks a character that couldn't be read.`)
    onText(text, result.lines)
  }

  return (
    <div className={className}>
      <label className={`inline-block font-sans text-[13px] text-text-muted underline ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
        {busy ? 'Reading photo...' : 'Read the runout from a photo'}
        <input type="file" accept="image/*" onChange={handleFile} disabled={busy} className="hidden" aria-label="Upload a photo of the runout etching" />
      </label>
      {note && <p className="m-0 mt-1 font-sans text-[12px] text-text-muted">{note}</p>}
      {error && <p role="alert" className="m-0 mt-1 font-sans text-[12px] text-[#a33]">{error}</p>}
    </div>
  )
}

export default RunoutPhotoButton
