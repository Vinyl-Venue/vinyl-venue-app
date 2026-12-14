import { useState } from 'react'

// A label with a small "?" that opens a plain-English explanation and an
// example. Tap-friendly (no hover needed), so it works on phones too.
function TipRow({ label, children, tip, example }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="py-0.5">
      <div className="grid grid-cols-[110px_1fr] gap-x-3 text-[13px]">
        <span className="text-text-muted">
          {label}
          {tip && (
            <button
              type="button"
              aria-label={`What is ${label}?`}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="ml-1 w-[15px] h-[15px] rounded-full border border-border-strong bg-transparent text-[10px] leading-none text-text-muted cursor-pointer align-middle hover:border-accent hover:text-accent"
            >
              ?
            </button>
          )}
        </span>
        <span className="text-text break-words">{children}</span>
      </div>
      {open && tip && (
        <p className="m-0 mt-1 ml-[122px] text-[12px] text-text-muted">
          {tip}
          {example && <span className="text-text-faint"> Example: {example}</span>}
        </p>
      )}
    </div>
  )
}

export default TipRow
