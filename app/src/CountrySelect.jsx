import { useEffect, useMemo, useRef, useState } from 'react'

/** 'IN' -> 🇮🇳. Degrades to the bare letters on platforms without flag glyphs. */
const flagOf = (code) =>
  /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    : ''

/**
 * A searchable country picker — the native <select> can't be themed and buries
 * one country in 240-odd, so this replaces it with styled HTML: type to filter
 * by name or dialling code, arrow keys to move, Enter to pick, Escape to close.
 *
 * `countries` is [{ code, name, dial }]. Value and onChange speak ISO codes.
 */
export default function CountrySelect({ value, onChange, countries, label, hint, compact }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const searchRef = useRef(null)
  const listRef = useRef(null)

  const selected = useMemo(() => countries.find((c) => c.code === value), [countries, value])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return countries
    const digits = q.replace(/\D/g, '')
    return countries.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().startsWith(q) ||
        (digits && c.dial.includes(digits)),
    )
  }, [countries, query])

  // On open (and as the filter changes), highlight the current choice or the top.
  useEffect(() => {
    if (!open) return
    const i = filtered.findIndex((c) => c.code === value)
    setActive(i >= 0 ? i : 0)
  }, [open, filtered, value])

  useEffect(() => {
    if (open) searchRef.current?.focus()
  }, [open])

  // Click anywhere outside closes it.
  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // Keep the highlighted row in view while arrowing.
  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector('.cs-option.active')?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  const choose = (code) => {
    onChange(code)
    setOpen(false)
    setQuery('')
    triggerRef.current?.focus()
  }

  const onSearchKey = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (filtered[active]) choose(filtered[active].code)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
  }

  return (
    <div className={`cs ${compact ? 'compact' : ''}`} ref={rootRef}>
      {label && <span className="micro cs-label">{label}</span>}

      <button
        ref={triggerRef}
        type="button"
        className="cs-trigger"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="cs-current">
          <span className="cs-flag" aria-hidden="true">
            {selected ? flagOf(selected.code) : ''}
          </span>
          <span className="cs-name">{selected ? selected.name : 'Choose a country'}</span>
          {selected && <span className="cs-dial tnum">+{selected.dial}</span>}
        </span>
        <svg className="cs-chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            d="M6 9l6 6 6-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <div className="cs-panel">
          <input
            ref={searchRef}
            className="cs-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder="Search country or code"
            aria-label="Search country"
            inputMode="search"
          />
          <ul className="cs-list" ref={listRef} role="listbox">
            {filtered.length === 0 && <li className="cs-empty">No match</li>}
            {filtered.map((c, i) => (
              <li key={c.code}>
                <button
                  type="button"
                  data-code={c.code}
                  role="option"
                  aria-selected={c.code === value}
                  className={`cs-option ${i === active ? 'active' : ''} ${
                    c.code === value ? 'sel' : ''
                  }`}
                  onClick={() => choose(c.code)}
                  onMouseMove={() => setActive(i)}
                >
                  <span className="cs-flag" aria-hidden="true">
                    {flagOf(c.code)}
                  </span>
                  <span className="cs-name">{c.name}</span>
                  <span className="cs-dial tnum">+{c.dial}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hint && <span className="hint cs-hint">{hint}</span>}
    </div>
  )
}
