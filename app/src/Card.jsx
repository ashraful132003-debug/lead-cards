import { useState } from 'react'
import { dirOf, formatCount, formatRating } from './text'
import { LOG_STATUSES, statusMeta } from './lib/log'

function Stars({ rating }) {
  if (typeof rating !== 'number') return null
  return (
    <span className="stars" aria-label={`Rated ${formatRating(rating)} out of 5`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M12 2.5l2.9 5.9 6.5.95-4.7 4.58 1.11 6.47L12 17.35l-5.81 3.05 1.11-6.47-4.7-4.58 6.5-.95z" />
      </svg>
      <span className="tnum">{formatRating(rating)}</span>
    </span>
  )
}

/** The WhatsApp mark, drawn inline so the button needs no image request. */
function WaGlyph() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M16 .5C7.4.5.5 7.4.5 16c0 2.8.7 5.5 2.1 7.9L.4 31.5l7.8-2.1c2.3 1.3 4.9 1.9 7.6 1.9h.1c8.6 0 15.5-7 15.5-15.5S24.6.5 16 .5zm0 28.3h-.1c-2.4 0-4.7-.6-6.7-1.9l-.5-.3-4.6 1.2 1.2-4.5-.3-.5c-1.3-2.1-2-4.5-2-7C2.6 8.6 8.6 2.6 16 2.6c3.6 0 6.9 1.4 9.4 3.9 2.5 2.5 3.9 5.9 3.9 9.4 0 7.4-6 13.4-13.3 13.4zm7.4-9.9c-.4-.2-2.4-1.2-2.7-1.3-.4-.1-.6-.2-.9.2-.3.4-1 1.3-1.2 1.5-.2.2-.4.3-.8.1-.4-.2-1.7-.6-3.3-2-1.2-1.1-2-2.4-2.3-2.8-.2-.4 0-.6.2-.8.2-.2.4-.4.5-.7.2-.2.2-.4.4-.6.1-.3 0-.5 0-.7-.1-.2-.9-2.1-1.2-2.9-.3-.8-.6-.7-.9-.7h-.7c-.2 0-.6.1-.9.5-.3.4-1.2 1.2-1.2 2.9 0 1.7 1.2 3.4 1.4 3.6.2.2 2.5 3.8 6 5.3.8.4 1.5.6 2 .7.8.3 1.6.2 2.2.1.7-.1 2.1-.9 2.4-1.7.3-.8.3-1.5.2-1.7-.1-.1-.3-.2-.7-.4z" />
    </svg>
  )
}

/** The action. Everything else on the card exists to support this one element. */
function Phone({ lead }) {
  if (!lead.phoneE164) {
    // Label above the value, same as every other state. A full-size em dash
    // here reads as a redaction bar or a stalled skeleton, not as absence —
    // so the words carry it and the dash stays quiet.
    return (
      <div className="phone none">
        <span className="micro">No number yet</span>
        <span className="digits">—</span>
      </div>
    )
  }

  // A number we flagged unusable never gets a wa.me link — it would open a dead
  // chat. It gets tel: and says so plainly. A fact about the lead, not an error.
  const usable = lead.whatsappOk && lead.waLink
  const href = usable ? lead.waLink : `tel:${lead.phoneE164}`

  return (
    <a
      className={`phone ${usable ? 'wa' : 'tel'}`}
      href={href}
      target={usable ? '_blank' : undefined}
      rel={usable ? 'noreferrer' : undefined}
    >
      <span className="micro">{usable ? 'WhatsApp' : 'Call only'}</span>
      {/* bdi keeps '+91 …' reading left-to-right even inside an RTL card. */}
      <bdi className="digits tnum" dir="ltr">
        {lead.phoneDisplay || lead.phoneE164}
      </bdi>
    </a>
  )
}

/**
 * The contact + log row. Fixed height and always present, so a card with a
 * WhatsApp number, a landline, or no number at all stays exactly as tall.
 */
function Actions({ lead, status, onLog }) {
  const [logging, setLogging] = useState(false)
  const usable = lead.whatsappOk && lead.waLink
  const current = statusMeta(status)

  if (logging) {
    return (
      <div className="card-actions logging">
        {LOG_STATUSES.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`log-opt tone-${s.tone} ${status === s.key ? 'on' : ''}`}
            onClick={() => {
              onLog(status === s.key ? '' : s.key)
              setLogging(false)
            }}
          >
            {s.label}
          </button>
        ))}
        <button
          type="button"
          className="log-opt log-cancel"
          onClick={() => setLogging(false)}
          aria-label="Cancel"
        >
          ✕
        </button>
      </div>
    )
  }

  return (
    <div className="card-actions">
      {usable ? (
        <>
          <a className="act act-wa" href={lead.waLink} target="_blank" rel="noreferrer">
            <WaGlyph />
            WhatsApp
          </a>
          <a className="act act-call" href={`tel:${lead.phoneE164}`}>
            Call
          </a>
        </>
      ) : lead.phoneE164 ? (
        <a className="act act-call solo" href={`tel:${lead.phoneE164}`}>
          Call
        </a>
      ) : (
        <span className="act act-empty">No number to contact</span>
      )}

      <button
        type="button"
        className={`act act-log ${current ? `logged tone-${current.tone}` : ''}`}
        onClick={() => setLogging(true)}
        aria-haspopup="true"
      >
        {current ? current.label : 'Log'}
      </button>
    </div>
  )
}

export default function Card({ lead, status = '', onLog }) {
  const meta = [
    lead.category,
    typeof lead.reviewCount === 'number' ? `${formatCount(lead.reviewCount)} reviews` : '',
  ].filter(Boolean)

  const current = statusMeta(status)
  const igHandle = lead.instagramHandle ? lead.instagramHandle.replace(/^@/, '') : ''

  return (
    <article className="card">
      {current && (
        <span className={`card-badge tone-${current.tone}`} aria-label={`Logged: ${current.label}`}>
          {current.label}
        </span>
      )}

      <header className="card-head">
        <h1 className="name" dir={dirOf(lead.businessName)}>
          {lead.businessName}
        </h1>

        {lead.ownerName && <p className="owner">{lead.ownerName}</p>}

        {(meta.length > 0 || typeof lead.rating === 'number') && (
          <p className="meta">
            <Stars rating={lead.rating} />
            {meta.map((m) => (
              <span key={m} className="meta-item">
                {m}
              </span>
            ))}
          </p>
        )}
      </header>

      <div className="card-hero">
        <Phone lead={lead} />

        {lead.domain && (
          <a className="domain" href={lead.websiteUrl} target="_blank" rel="noreferrer">
            {lead.domain}
          </a>
        )}
      </div>

      <Actions lead={lead} status={status} onLog={onLog} />

      <footer className="card-foot">
        {lead.address && (
          <p className="address" dir={dirOf(lead.address)}>
            {lead.address}
          </p>
        )}

        {lead.reviewSnippet && (
          <p className="snippet" dir={dirOf(lead.reviewSnippet)}>
            {lead.reviewSnippet}
          </p>
        )}

        {lead.notes && <p className="notes">{lead.notes}</p>}

        {(lead.mapsUrl || igHandle) && (
          <div className="foot-links">
            {lead.mapsUrl && (
              <a className="flink" href={lead.mapsUrl} target="_blank" rel="noreferrer">
                Open in Maps
              </a>
            )}
            {igHandle && (
              <a
                className="flink"
                href={`https://instagram.com/${igHandle}`}
                target="_blank"
                rel="noreferrer"
              >
                @{igHandle}
              </a>
            )}
          </div>
        )}
      </footer>
    </article>
  )
}
