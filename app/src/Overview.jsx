import { overview, OWNERS } from './lib/master'
import { LOG_STATUSES } from './lib/log'

function Tile({ label, value, sub }) {
  return (
    <div className="ov-tile">
      <span className="ov-value tnum">{value}</span>
      <span className="ov-label">{label}</span>
      {sub != null && <span className="ov-sub">{sub}</span>}
    </div>
  )
}

/** One labelled bar. `tone` is a CSS var name for the fill, or undefined. */
function Bar({ label, value, max, tone }) {
  const pct = max ? Math.round((value / max) * 100) : 0
  return (
    <div className="ov-bar">
      <span className="ov-bar-label">{label}</span>
      <span className="ov-bar-track">
        <span
          className="ov-bar-fill"
          style={{ width: `${pct}%`, background: tone ? `var(${tone})` : 'var(--ink-3)' }}
        />
      </span>
      <span className="ov-bar-value tnum">{value}</span>
    </div>
  )
}

export default function Overview({ leads, onBack }) {
  const s = overview(leads)
  const pct = (n) => (s.total ? `${Math.round((n / s.total) * 100)}%` : '0%')

  const ownerRows = [
    ...OWNERS.map((o) => ({ label: o.label, value: s.byOwner[o.key] || 0 })),
    { label: 'Unassigned', value: s.byOwner.unassigned || 0 },
  ]
  const ownerMax = Math.max(1, ...ownerRows.map((r) => r.value))

  const statusRows = LOG_STATUSES.map((st) => ({
    label: st.label,
    value: s.byStatus[st.key] || 0,
    tone: `--tone-${st.tone}`,
  }))
  const statusMax = Math.max(1, ...statusRows.map((r) => r.value))

  const partRows = Object.entries(s.byPart).sort((a, b) => b[1] - a[1])
  const partMax = Math.max(1, ...partRows.map(([, v]) => v))

  return (
    <div className="overview">
      <div className="ov-head">
        <h1>Overview</h1>
        <button type="button" className="tool" onClick={onBack}>
          Back to deck
        </button>
      </div>

      <div className="ov-tiles">
        <Tile label="Leads" value={s.total} />
        <Tile label="Logged" value={s.logged} sub={pct(s.logged)} />
        <Tile label="Unlogged" value={s.total - s.logged} />
        <Tile label="WhatsApp-able" value={s.withWhatsapp} sub={pct(s.withWhatsapp)} />
      </div>

      <section className="ov-section">
        <h2>By owner</h2>
        {ownerRows.map((r) => (
          <Bar key={r.label} label={r.label} value={r.value} max={ownerMax} />
        ))}
      </section>

      <section className="ov-section">
        <h2>By status</h2>
        {statusRows.map((r) => (
          <Bar key={r.label} label={r.label} value={r.value} max={statusMax} tone={r.tone} />
        ))}
      </section>

      <section className="ov-section">
        <h2>By part</h2>
        {partRows.length === 0 && <p className="ov-empty">No leads yet.</p>}
        {partRows.map(([label, value]) => (
          <Bar key={label} label={label} value={value} max={partMax} />
        ))}
      </section>
    </div>
  )
}
