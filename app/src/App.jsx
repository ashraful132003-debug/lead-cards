import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import Card from './Card'
import Upload from './Upload'
import { useDeck } from './deck'
import { useConfig } from './config'
import { useLog } from './lib/log'
import { exportXlsx } from './lib/export'

const SPRING = { type: 'spring', stiffness: 420, damping: 38, mass: 0.9 }
const SWIPE_COMMIT = 8000 // velocity x offset — how decisive a flick has to be

function Arrow({ dir, onClick, disabled, label }) {
  return (
    <button className="arrow" onClick={onClick} disabled={disabled} aria-label={label} type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          d={dir === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}

/** Type a position to jump. At 5,000 leads, arrows alone are not navigation. */
function Counter({ index, total, onJump }) {
  const [draft, setDraft] = useState('')
  const editing = draft !== ''

  const commit = (e) => {
    e.preventDefault()
    const n = parseInt(draft, 10)
    if (Number.isFinite(n)) onJump(Math.min(Math.max(n, 1), total) - 1)
    setDraft('')
  }

  return (
    <form className="counter" onSubmit={commit}>
      <input
        className="tnum"
        value={editing ? draft : index + 1}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
        onBlur={() => setDraft('')}
        inputMode="numeric"
        aria-label={`Lead ${index + 1} of ${total}. Type a number to jump.`}
        size={String(total).length}
      />
      <span className="of">/</span>
      <span className="total tnum">{total}</span>
    </form>
  )
}

export default function App() {
  const { config, error: configError } = useConfig()
  const prebuilt = useDeck()

  // A dropped scrape wins over whatever the pipeline last built.
  const [uploaded, setUploaded] = useState(null)
  const [index, setIndex] = useState(0)
  const [dir, setDir] = useState(1)
  const [exportError, setExportError] = useState('')
  const reduce = useReducedMotion()

  const deck = useMemo(() => {
    if (uploaded) {
      return {
        total: uploaded.leads.length,
        leadAt: (i) => uploaded.leads[i],
        ensure: () => {},
        source: uploaded.fileName,
      }
    }
    return { ...prebuilt, source: '' }
  }, [uploaded, prebuilt])

  const { total, leadAt, ensure } = deck

  // The call log is scoped to the deck: each dropped file keeps its own, and a
  // prebuilt deck keeps one too. Same file re-dropped -> same log (ids are stable).
  const deckKey = uploaded
    ? `file:${uploaded.fileName || 'scrape'}`
    : prebuilt.meta
      ? 'prebuilt'
      : ''
  const { statusOf, setStatus, counts } = useLog(deckKey)

  // Only ever the current card and its two neighbours. This is why a
  // 100,000-lead deck opens as fast as a 100-lead one.
  useEffect(() => {
    ensure(index)
    ensure(index - 1)
    ensure(index + 1)
  }, [index, ensure])

  const go = useCallback(
    (delta) => {
      setIndex((i) => {
        const next = i + delta
        if (next < 0 || next >= total) return i // the deck does not wrap
        setDir(delta)
        return next
      })
    },
    [total],
  )

  const jump = useCallback((target) => {
    setIndex((i) => {
      if (target === i) return i
      setDir(target > i ? 1 : -1)
      return target
    })
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof HTMLInputElement) return
      if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  const takeLeads = useCallback((leads, meta) => {
    setUploaded({ leads, ...meta })
    setIndex(0)
    setDir(1)
  }, [])

  if (configError) {
    return (
      <main className="stage empty">
        <p className="notice">{configError}</p>
      </main>
    )
  }

  // Decide only once both fetches have landed, so a real deck never flashes the
  // drop zone on its way in.
  if (!config || !prebuilt.settled) {
    return (
      <main className="stage empty">
        <p className="notice">Loading…</p>
      </main>
    )
  }

  // No scrape dropped and no deck built — ask for a file. This is the front
  // door, not an error state.
  if (!uploaded && total === 0) {
    return (
      <main className="stage">
        <Upload config={config} onLeads={takeLeads} />
      </main>
    )
  }

  const lead = leadAt(index)
  const atStart = index === 0
  const atEnd = index >= total - 1

  const enter = (d) => (reduce ? { opacity: 0 } : { opacity: 0, x: d > 0 ? 90 : -90, scale: 0.97 })
  const exit = (d) => (reduce ? { opacity: 0 } : { opacity: 0, x: d > 0 ? -90 : 90, scale: 0.97 })

  return (
    <main className="stage">
      <div className="rig">
        <Arrow dir="left" onClick={() => go(-1)} disabled={atStart} label="Previous lead" />

        <div className="slot">
          <AnimatePresence initial={false} custom={dir} mode="popLayout">
            <motion.div
              key={index}
              className="slide"
              custom={dir}
              initial={enter(dir)}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={exit(dir)}
              transition={reduce ? { duration: 0 } : SPRING}
              drag={reduce ? false : 'x'}
              dragElastic={0.14}
              dragConstraints={{ left: 0, right: 0 }}
              onDragEnd={(_, info) => {
                const power = info.offset.x * info.velocity.x
                if (info.offset.x < -40 && power > SWIPE_COMMIT) go(1)
                else if (info.offset.x > 40 && power > SWIPE_COMMIT) go(-1)
              }}
            >
              {lead ? (
                <Card
                  lead={lead}
                  status={statusOf(lead.id)}
                  onLog={(s) => setStatus(lead.id, s)}
                />
              ) : (
                <article className="card skeleton" aria-busy="true" />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <Arrow dir="right" onClick={() => go(1)} disabled={atEnd} label="Next lead" />
      </div>

      <Counter index={index} total={total} onJump={jump} />

      {counts.logged > 0 && (
        <p className="progress">
          {counts.logged} of {total} logged
        </p>
      )}

      <div className="tools">
        <button type="button" onClick={() => setUploaded(null)} className="tool">
          {uploaded ? 'Drop another file' : 'Open a file'}
        </button>
        {uploaded && (
          <>
            <span className="tool-sep" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              className="tool"
              onClick={() => {
                setExportError('')
                // The Excel writer is fetched on click; a failed chunk load must
                // say so rather than leaving a button that does nothing.
                exportXlsx(uploaded.leads, uploaded.fileName).catch(() =>
                  setExportError('Could not build the .xlsx. Reload and try again.'),
                )
              }}
            >
              Download cleaned .xlsx
            </button>
          </>
        )}
        {uploaded?.fileName && <span className="tool-file">{uploaded.fileName}</span>}
      </div>

      {exportError && (
        <p className="notice" role="alert">
          {exportError}
        </p>
      )}
    </main>
  )
}
