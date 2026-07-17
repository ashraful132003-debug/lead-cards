import { useCallback, useMemo, useRef, useState } from 'react'
import { getCountries, getCountryCallingCode } from 'libphonenumber-js'
import { leadsFromCsv, ScrapeError, guessRegion } from './lib/clean'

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

export default function Upload({ config, onLeads }) {
  const countries = useCountries()
  const [region, setRegion] = useState(() => {
    const guess = guessRegion()
    return getCountries().includes(guess) ? guess : config?.default_region || getCountries()[0]
  })
  const [over, setOver] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef(null)

  const handle = useCallback(
    async (file) => {
      if (!file) return
      setError('')
      setBusy(true)
      try {
        const text = await file.text()
        const leads = leadsFromCsv(text, { region, config })
        onLeads(leads, { region, fileName: file.name })
      } catch (e) {
        setError(
          e instanceof ScrapeError
            ? e.message
            : `Could not read ${file.name}. Is it the CSV the scraper exported?`,
        )
      } finally {
        setBusy(false)
      }
    },
    [region, config, onLeads],
  )

  return (
    <div className="upload">
      <div className="up-head">
        <h1>Drop your scrape in</h1>
        <p>
          The CSV straight from the Maps scraper — any niche, any country. It is read here
          in your browser and never uploaded anywhere.
        </p>
      </div>

      <label className="up-region">
        <span className="micro">Country the scrape came from</span>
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
        aria-label="Choose a scrape CSV"
      >
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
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
        <p className="dz-main">{busy ? 'Reading…' : 'Drop the CSV here'}</p>
        <p className="dz-sub">or click to choose a file</p>
      </div>

      {error && (
        <p className="up-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
