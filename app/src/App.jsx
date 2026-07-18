import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import Card from './Card'
import Upload from './Upload'
import Logger from './Logger'
import Overview from './Overview'
import { useConfig } from './config'
import { useMaster, partsOf } from './lib/master'
import { exportMaster } from './lib/masterExport'

const SPRING = { type: 'spring', stiffness: 420, damping: 38, mass: 0.9 }
const SWIPE_COMMIT = 8000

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

/** Type a position to jump. At thousands of leads, arrows alone are not navigation. */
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
        value={editing ? draft : total ? index + 1 : 0}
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

/** Name a batch before it joins the master. Duplicates are dropped on add. */
function PartPrompt({ leads, suggested, onAdd, onCancel }) {
  const [label, setLabel] = useState(suggested || '')
  const go = () => label.trim() && onAdd(label.trim())
  return (
    <div className="part-prompt">
      <div className="up-head">
        <h1>
          Add {leads.length} lead{leads.length === 1 ? '' : 's'} to the master
        </h1>
        <p>
          Give this batch a part label so you can filter by it later. Anything already in the
          master — same name, phone and address — is dropped automatically.
        </p>
      </div>
      <label className="pp-field">
        <span className="micro">Part label</span>
        <input
          className="part-input"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
          placeholder="e.g. Batch A, Downtown, Oct scrape"
          autoFocus
        />
      </label>
      <div className="pp-actions">
        <button type="button" className="tool part-cancel" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn-primary part-add" onClick={go} disabled={!label.trim()}>
          Add to master
        </button>
      </div>
    </div>
  )
}

/** Filter the deck to one, several, or all parts. */
function PartsFilter({ parts, selected, onAll, onToggle }) {
  if (parts.length <= 1) return null
  const all = selected === null
  return (
    <div className="parts-filter" role="group" aria-label="Filter by part">
      <button type="button" className={`part-chip ${all ? 'on' : ''}`} onClick={onAll}>
        All
      </button>
      {parts.map((p) => (
        <button
          key={p}
          type="button"
          className={`part-chip ${!all && selected.has(p) ? 'on' : ''}`}
          aria-pressed={!all && selected.has(p)}
          onClick={() => onToggle(p)}
        >
          {p}
        </button>
      ))}
    </div>
  )
}

export default function App() {
  const { config, error: configError } = useConfig()
  const master = useMaster()
  const reduce = useReducedMotion()

  const [view, setView] = useState('deck') // 'deck' | 'add' | 'part' | 'overview'
  const [pending, setPending] = useState(null) // { leads, suggested }
  const [selectedParts, setSelectedParts] = useState(null) // null = All, else Set
  const [index, setIndex] = useState(0)
  const [dir, setDir] = useState(1)
  const [flash, setFlash] = useState('')
  const [exportError, setExportError] = useState('')

  const parts = useMemo(() => partsOf(master.leads), [master.leads])

  const filtered = useMemo(() => {
    if (selectedParts === null) return master.leads
    return master.leads.filter((l) => selectedParts.has(l.part || '(no part)'))
  }, [master.leads, selectedParts])

  const total = filtered.length
  const lead = filtered[index]

  useEffect(() => {
    setIndex((i) => Math.min(i, Math.max(0, total - 1)))
  }, [total])

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(''), 4000)
    return () => clearTimeout(t)
  }, [flash])

  const go = useCallback(
    (delta) => {
      setIndex((i) => {
        const next = i + delta
        if (next < 0 || next >= total) return i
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

  const takeNewLeads = useCallback((leads, meta) => {
    setPending({ leads, suggested: (meta?.fileName || '').replace(/\.[^.]+$/, '') })
    setView('part')
  }, [])

  const takeMaster = useCallback(
    async (rows) => {
      await master.replaceAll(rows)
      setSelectedParts(null)
      setIndex(0)
      setView('deck')
      setFlash(`Loaded ${rows.length} lead${rows.length === 1 ? '' : 's'} from the master file.`)
    },
    [master],
  )

  const confirmPart = useCallback(
    async (label) => {
      const part = label || '(no part)'
      const { added, dropped } = await master.addLeads(pending.leads, part)
      setPending(null)
      // Focus the new part only if something actually landed in it; an
      // all-duplicate batch would otherwise leave an empty filter.
      setSelectedParts(added ? new Set([part]) : null)
      setIndex(0)
      setView('deck')
      setFlash(
        added
          ? `Added ${added} lead${added === 1 ? '' : 's'}` +
              (dropped ? `, dropped ${dropped} duplicate${dropped === 1 ? '' : 's'}` : '')
          : `Nothing new — all ${dropped} were already in the master.`,
      )
    },
    [master, pending],
  )

  const togglePart = useCallback((p) => {
    setIndex(0)
    setSelectedParts((prev) => {
      if (prev === null) return new Set([p])
      const next = new Set(prev)
      if (next.has(p)) next.delete(p)
      else next.add(p)
      return next.size ? next : null
    })
  }, [])

  if (configError) {
    return (
      <main className="stage empty">
        <p className="notice">{configError}</p>
      </main>
    )
  }

  if (!config || !master.ready) {
    return (
      <main className="stage empty">
        <p className="notice">Loading…</p>
      </main>
    )
  }

  const upload = (
    <Upload config={config} onNewLeads={takeNewLeads} onMaster={takeMaster} />
  )

  if (view === 'part' && pending) {
    return (
      <main className="stage">
        <PartPrompt
          leads={pending.leads}
          suggested={pending.suggested}
          onAdd={confirmPart}
          onCancel={() => {
            setPending(null)
            setView(master.leads.length ? 'deck' : 'add')
          }}
        />
      </main>
    )
  }

  if (view === 'overview') {
    return (
      <main className="stage">
        <Overview leads={master.leads} onBack={() => setView('deck')} />
      </main>
    )
  }

  // The front door when there is nothing yet, or when adding more.
  if (view === 'add' || master.leads.length === 0) {
    return <main className="stage">{upload}</main>
  }

  // A filter that matches nothing (e.g. every part deselected) — offer a way out
  // rather than a stalled skeleton.
  if (total === 0) {
    return (
      <main className="stage">
        <PartsFilter
          parts={parts}
          selected={selectedParts}
          onAll={() => {
            setIndex(0)
            setSelectedParts(null)
          }}
          onToggle={togglePart}
        />
        <p className="notice">No leads in this filter.</p>
        <div className="tools">
          <button type="button" onClick={() => setSelectedParts(null)} className="tool">
            Show all
          </button>
          <span className="tool-sep" aria-hidden="true">·</span>
          <button type="button" onClick={() => setView('add')} className="tool">
            Add leads
          </button>
        </div>
      </main>
    )
  }

  const atStart = index === 0
  const atEnd = index >= total - 1
  const enter = (d) => (reduce ? { opacity: 0 } : { opacity: 0, x: d > 0 ? 90 : -90, scale: 0.97 })
  const exit = (d) => (reduce ? { opacity: 0 } : { opacity: 0, x: d > 0 ? -90 : 90, scale: 0.97 })

  return (
    <main className="stage">
      <PartsFilter
        parts={parts}
        selected={selectedParts}
        onAll={() => {
          setIndex(0)
          setSelectedParts(null)
        }}
        onToggle={togglePart}
      />

      <div className="rig">
        <Arrow dir="left" onClick={() => go(-1)} disabled={atStart} label="Previous lead" />

        <div className="slot">
          <AnimatePresence initial={false} custom={dir} mode="popLayout">
            <motion.div
              key={lead ? lead.id : 'empty'}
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
              {lead ? <Card lead={lead} /> : <article className="card skeleton" aria-busy="true" />}
            </motion.div>
          </AnimatePresence>
        </div>

        <Arrow dir="right" onClick={() => go(1)} disabled={atEnd} label="Next lead" />
      </div>

      <Counter index={index} total={total} onJump={jump} />

      <Logger
        lead={lead}
        onStatus={(s) => lead && master.setStatus(lead.id, s)}
        onOwner={(o) => lead && master.setOwner(lead.id, o)}
      />

      <div className="tools">
        <button type="button" onClick={() => setView('add')} className="tool">
          Add leads
        </button>
        <span className="tool-sep" aria-hidden="true">·</span>
        <button type="button" onClick={() => setView('overview')} className="tool">
          Overview
        </button>
        <span className="tool-sep" aria-hidden="true">·</span>
        <button
          type="button"
          className="tool"
          onClick={() => {
            setExportError('')
            exportMaster(master.leads).catch(() =>
              setExportError('Could not build the .xlsx. Reload and try again.'),
            )
          }}
        >
          Export master .xlsx
        </button>
      </div>

      {flash && <p className="flash">{flash}</p>}
      {exportError && (
        <p className="notice" role="alert">
          {exportError}
        </p>
      )}
    </main>
  )
}
