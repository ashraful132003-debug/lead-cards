import { LOG_STATUSES } from './lib/log'
import { OWNERS } from './lib/master'

/**
 * Log the current lead: a call status, and which of the three the lead belongs
 * to. It sits under the deck rather than on the card so there is room for both
 * rows and nothing gets clipped. Clicking a set value again clears it.
 */
export default function Logger({ lead, onStatus, onOwner }) {
  if (!lead) return null
  return (
    <div className="logger">
      <div className="log-row">
        <span className="log-label">Log</span>
        {LOG_STATUSES.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`log-chip tone-${s.tone} ${lead.status === s.key ? 'on' : ''}`}
            aria-pressed={lead.status === s.key}
            onClick={() => onStatus(lead.status === s.key ? '' : s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="log-row">
        <span className="log-label">Owner</span>
        {OWNERS.map((o) => (
          <button
            key={o.key}
            type="button"
            className={`log-chip owner-chip ${lead.owner === o.key ? 'on' : ''}`}
            aria-pressed={lead.owner === o.key}
            onClick={() => onOwner(lead.owner === o.key ? '' : o.key)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}
