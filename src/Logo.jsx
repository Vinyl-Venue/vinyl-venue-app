// Vinyl Venue logo: turntable mark plus optional wordmark and tagline.
export function LogoMark({ size = 64, title = 'Vinyl Venue' }) {
  return (
    <svg viewBox="0 0 400 400" width={size} height={size} role="img" aria-label={title} xmlns="http://www.w3.org/2000/svg">
      <polygon points="371.6,200.7 272.1,286.9 272.1,304.9 371.6,218.7" fill="#1A1A1A" stroke="#1A1A1A" strokeWidth="5" strokeLinejoin="round" /><polygon points="28.4,227.3 272.1,286.9 272.1,304.9 28.4,245.3" fill="#1A1A1A" stroke="#1A1A1A" strokeWidth="5" strokeLinejoin="round" /><polygon points="127.9,141.1 371.6,200.7 272.1,286.9 28.4,227.3" fill="#FAFAF8" stroke="#1A1A1A" strokeWidth="5" strokeLinejoin="round" /><ellipse cx="174.2" cy="210.8" rx="84.0" ry="38.6" fill="#FAFAF8" stroke="#1A1A1A" strokeWidth="5"/><path d="M90.2 210.8 L90.2 201.8 L258.2 201.8 L258.2 210.8 A84 38.6 0 0 1 90.2 210.8" fill="#FAFAF8" stroke="none"/><path d="M90.2 210.8 L90.2 201.8 M258.2 210.8 L258.2 201.8" stroke="#1A1A1A" strokeWidth="5" strokeLinecap="round"/><path d="M90.2 210.8 A84 38.6 0 0 0 258.2 210.8" fill="none" stroke="#1A1A1A" strokeWidth="5"/><ellipse cx="174.2" cy="201.8" rx="84.0" ry="38.6" fill="#FAFAF8" stroke="#1A1A1A" strokeWidth="5"/><ellipse cx="174.2" cy="201.8" rx="74.0" ry="34.0" fill="#1A1A1A" stroke="#1A1A1A" strokeWidth="1"/><ellipse cx="174.2" cy="201.8" rx="58.0" ry="26.7" fill="none" stroke="#5a5a5a" strokeWidth="1.2"/><ellipse cx="174.2" cy="201.8" rx="44.0" ry="20.2" fill="none" stroke="#5a5a5a" strokeWidth="1.2"/><ellipse cx="174.2" cy="201.8" rx="26" ry="12.0" fill="#D62828"/><circle cx="174.2" cy="201.8" r="3" fill="#FAFAF8"/><ellipse cx="318.3" cy="209.6" rx="14.0" ry="6.4" fill="#FAFAF8" stroke="#1A1A1A" strokeWidth="5"/><line x1="318.3" y1="209.6" x2="318.3" y2="173.6" stroke="#1A1A1A" strokeWidth="5" strokeLinecap="round" /><line x1="318.3" y1="173.6" x2="345.3" y2="166.9" stroke="#1A1A1A" strokeWidth="5" strokeLinecap="round" /><line x1="318.3" y1="173.6" x2="207.8" y2="223.7" stroke="#FAFAF8" strokeWidth="10" strokeLinecap="round" /><line x1="318.3" y1="173.6" x2="207.8" y2="223.7" stroke="#1A1A1A" strokeWidth="4.0" strokeLinecap="round" /><circle cx="207.8" cy="223.7" r="5.5" fill="#D62828" stroke="#FAFAF8" strokeWidth="2"/>
    </svg>
  )
}

// layout="stacked": mark above wordmark (auth pages, landing). layout="inline": mark beside wordmark (header).
function Logo({ size = 96, layout = 'stacked', tagline = false, className = '' }) {
  if (layout === 'inline') {
    return (
      <span className={`inline-flex items-center gap-2 ${className}`}>
        <LogoMark size={size} />
        <span className="font-serif italic text-text text-2xl leading-none">Vinyl Venue</span>
      </span>
    )
  }
  return (
    <div className={`flex flex-col items-center ${className}`}>
      <LogoMark size={size} />
      <span className="font-serif italic text-text text-3xl leading-none mt-1">Vinyl Venue</span>
      {tagline && (
        <span className="mt-3 font-sans text-[11px] font-medium tracking-[0.34em] text-text-muted">
          COLLECT <span className="text-accent">&amp;</span> CONNECT
        </span>
      )}
    </div>
  )
}

export default Logo
