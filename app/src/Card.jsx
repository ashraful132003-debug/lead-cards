import { dirOf, formatCount, formatRating } from './text'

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

export default function Card({ lead }) {
  const meta = [
    lead.category,
    typeof lead.reviewCount === 'number' ? `${formatCount(lead.reviewCount)} reviews` : '',
  ].filter(Boolean)

  return (
    <article className="card">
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

        {lead.mapsUrl && (
          <a className="maps" href={lead.mapsUrl} target="_blank" rel="noreferrer">
            Open in Maps
          </a>
        )}
      </footer>
    </article>
  )
}
