import { useCallback, useMemo, useRef, useState } from 'react'
import { getCountries, getCountryCallingCode } from 'libphonenumber-js'
import { leadsFromCsv, ScrapeError, guessRegion, isScrapeHeader } from './lib/clean'
import { IMPORT_FIELDS, parseFile } from './lib/import'
import Mapper from './Mapper'

/** Country list comes from libphonenumber itself — never a list we typed out. */
function useCountries() {
  return useMemo(() => {
    let names
    try {
      names = new Intl.DisplayNames(undefined, { type: 'region' })
    } catch {
      names = null
    }
    return getCountries()
      .map((c) => ({
        code: c,
        label: `${names?.of(c) || c}  +${getCountryCallingCode(c)}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [])
}

const ACCEPT =
  '.csv,.xlsx,.xls,text/csv,' +
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,' +
  'application/vnd.ms-excel'

export default function Upload({ config, onLeads }) {
  const countries = useCountries()
  const [region, setRegion] = useState(() => {
    const guess = guessRegion()
    return getCountries().includes(guess) ? guess : config?.default_region || getCountries()[0]
  })
  const [over, setOver] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // A non-scrape file waiting on the column mapper. Null means: show the drop zone.
  const [pending, setPending] = useState(null)
  const input = useRef(null)

  const handle = useCallback(
    async (file) => {
      if (!file) return
      setError('')
      setBusy(true)
      try {
        const parsed = await parseFile(file)
        // A raw Maps scrape has fixed columns and needs no mapping — straight to cards.
        if (parsed.isCsv && isScrapeHeader(parsed.columns)) {
          onLeads(leadsFromCsv(parsed.text, { region, config }), {
            region,
            fileName: parsed.fileName,
          })
          return
        }
        // Anything else — your own sheet — goes through the mapper.
        setPending(parsed)
      } catch (e) {
        setError(
          e instanceof ScrapeError
            ? e.message
            : `Could not read ${file.name}. Export it as a .csv or .xlsx and try again.`,
        )
      } finally {
        setBusy(false)
      }
    },
    [region, config, onLeads],
  )

  if (pending) {
    return (
      <Mapper
        columns={pending.columns}
        rows={pending.rows}
        region={region}
        setRegion={setRegion}
        countries={countries}
        config={config}
        onBuild={(leads) => onLeads(leads, { region, fileName: pending.fileName })}
        onBack={() => setPending(null)}
      />
    )
  }

  const optionalCount = IMPORT_FIELDS.filter((f) => !f.required).length

  return (
    <div className="upload">
      <div className="up-head">
        <h1>Drop your leads in</h1>
        <p>
          A Google Maps scrape, or any spreadsheet of your own — CSV or Excel. Your own sheet
          gets a quick column-matching step. It is read here in your browser and never uploaded
          anywhere.
        </p>
      </div>

      <label className="up-region">
        <span className="micro">Country the numbers are from</span>
        <select value={region} onChange={(e) => setRegion(e.target.value)}>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </select>
        <span className="hint">
          Sets how phone numbers are read — a landline here is a landline everywhere.
        </span>
      </label>

      <div
        className={`dropzone ${over ? 'over' : ''} ${busy ? 'busy' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          handle(e.dataTransfer.files?.[0])
        }}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            input.current?.click()
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="Choose a CSV or Excel file"
      >
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          onChange={(e) => handle(e.target.files?.[0])}
          hidden
        />
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <p className="dz-main">{busy ? 'Reading…' : 'Drop the file here'}</p>
        <p className="dz-sub">CSV or Excel · or click to choose</p>
      </div>

      <details className="guide">
        <summary>Which columns can I use?</summary>
        <div className="guide-body">
          <p>
            A raw Maps scrape just works. For your own sheet you’ll match your columns to these —
            <strong> 1 required</strong>, <strong>{optionalCount} optional</strong>. Header names
            don’t have to match; the mapper guesses and you confirm.
          </p>
          <ul className="guide-list">
            {IMPORT_FIELDS.map((f) => (
              <li key={f.key}>
                <span className="g-name">{f.label}</span>
                <span className={f.required ? 'g-req' : 'g-opt'}>
                  {f.required ? 'required' : 'optional'}
                </span>
                <span className="g-hint">{f.hint}</span>
              </li>
            ))}
          </ul>
        </div>
      </details>

      {error && (
        <p className="up-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
