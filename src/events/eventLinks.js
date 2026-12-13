// Builds the public guest link for an event and shares it (native share sheet on phones, clipboard elsewhere).
export function eventUrl(token) {
  return `${window.location.origin}/e/${token}`
}

// Returns 'shared', 'copied' or 'failed'.
export async function shareEventLink(ev) {
  const url = eventUrl(ev.token)
  const text = `Help me build the playlist for ${ev.title}. Pick a few records from my shelf:`
  if (navigator.share) {
    try {
      await navigator.share({ title: ev.title, text, url })
      return 'shared'
    } catch (err) {
      if (err && err.name === 'AbortError') return 'failed'
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch (err) {
    window.prompt('Copy this link', url)
    return 'copied'
  }
}
