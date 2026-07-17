import { useMemo, useState } from 'react'
import { IMPORT_FIELDS, guessMapping, leadsFromRows } from './lib/import'
import { cleanCell } from './lib/clean'

/**
 * Match the columns of an arbitrary spreadsheet to the card's fields.
 *
 * The mapping opens pre-guessed from the headers, and every cell shows a live
 * sample from the file, so a wrong guess is obvious before any card is built.
 * Only the business name is required.
 */
export default function Mapper({ columns, rows, region, setRegion, countries, config, onBuild, onBack }) {
  const [mapping, setMapping] = useState(() => guessMapping(columns))
  const [error, setError] = useState('')

  const set = (key, col) => setMapping((m) => ({ ...m, [key]: col }))

  // First non-empty value under a mapped column — the "this is what you'll get" hint.
  const sampleFor = (key) => {
    const col = mapping[key]
    if (!col) return ''
    for (const r of rows) {
      const v = cleanCell(r[col])
      if (v) return v.length > 30 ? v.slice(0, 29) + '…' : v
    }
    return ''
  }

  const namedCount = useMemo(() => {
    if (!mapping.businessName) return 0
    let n = 0
    for (const r of rows) if (cleanCell(r[mapping.businessName])) n++
    return n
  }, [mapping.businessName, rows])

  const build = () => {
    setError('')
    try {
      onBuild(leadsFromRows(rows, mapping, { region, config }))
    } catch (e) {
      setError(e?.message || 'Could not build the deck from that mapping.')
    }
  }

  return (
    <div className="mapper">
      <div className="mp-head">
        <h1>Match your columns</h1>
        <p>
          Guessed from your headers — fix any that are off, then build the deck. Only the
          business name is required; skip the rest you don’t have.
        </p>
      </div>

      <label className="mp-region">
        <span className="micro">Country the numbers are from</span>
        <select value={region} onChange={(e) => setRegion(e.target.value)}>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      <div className="mp-grid">
        {IMPORT_FIELDS.map((f) => {
          const sample = sampleFor(f.key)
          return (
            <div className={`mp-row ${f.required ? 'req' : ''}`} key={f.key}>
              <div className="mp-field">
                <span className="mp-label">
                  {f.label}
                  {f.required && <em className="mp-req">required</em>}
                </span>
                <span className="mp-hint">{f.hint}</span>
              </div>
              <div className="mp-pick">
                <select
                  className="map-select"
                  data-field={f.key}
                  value={mapping[f.key] || ''}
                  onChange={(e) => set(f.key, e.target.value)}
                  aria-label={`Column for ${f.label}`}
                >
                  <option value="">{f.required ? '— choose a column —' : '— skip —'}</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <span className="mp-sample" title={sample}>
                  {sample}
                </span>
              </div>
            </div>
          )
        })}
      </div>

      {error && (
        <p className="up-error" role="alert">
          {error}
        </p>
      )}

      <div className="mp-actions">
        <button type="button" className="map-back tool" onClick={onBack}>
          Back
        </button>
        <button
          type="button"
          className="map-build btn-primary"
          onClick={build}
          disabled={!mapping.businessName}
        >
          Build {namedCount || rows.length} card{(namedCount || rows.length) === 1 ? '' : 's'}
        </button>
      </div>
    </div>
  )
}
