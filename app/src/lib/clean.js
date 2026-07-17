/**
 * The browser cleaner — the same rules as pipeline/clean.py, so a CSV dropped on
 * the page becomes exactly the cards the pipeline would have produced.
 *
 * The two are checked against each other row-for-row by pipeline/verify_parity.py.
 * If they ever disagree, that test fails: a second, subtly different cleaner is
 * worse than no browser cleaner at all.
 *
 * Nothing here knows a country or a niche. Region is a parameter, the vocabulary
 * comes from config.json, and category is never read. See PRD §2.
 */
import Papa from 'papaparse'
// The /max metadata, not the default. The default build ships "min" metadata,
// which has no number-type data at all — getType() silently returns undefined,
// every number reads as not-a-mobile, and every card renders "call only" with
// no WhatsApp link. Caught by verify_parity.mjs; the bundle is ~140 KB larger
// and the feature does not work without it.
import { parsePhoneNumberFromString } from 'libphonenumber-js/max'

// Raw scrape columns (Google Maps DOM class names — stable across niches).
const COL = {
  mapsUrl: 'hfpxzc href',
  name: 'qBF1Pd',
  rating: 'MW4etd',
  reviews: 'UY7F9',
  category: 'W4Efsd',
  snippet: 'ah5Ghc',
  website: 'lcr4fd href',
  phone: 'UsdlK',
}
// The unstable block. Never read by position — see classifyChips(). PRD §4.1 A.
const CHIPS = ['W4Efsd 2', 'W4Efsd 3', 'W4Efsd 4', 'W4Efsd 5', 'W4Efsd 6']

// Named the way a person would name them. Nobody dropping a file knows what a
// qBF1Pd is, and an error that quotes one tells them nothing they can act on.
const REQUIRED = [
  { key: COL.name, label: 'business name' },
  { key: COL.category, label: 'category' },
]

// --------------------------------------------------------------- defect B

const MOJIBAKE = /[ÂÃ][-¿]|â€|Ã©|Ã¼/

/**
 * Undo a UTF-8-read-as-Latin-1 round trip, but only when it actually happened.
 * The guard matters more than the repair: run unconditionally on a clean file
 * this mangles every '·' on the page.
 */
function repairMojibake(s) {
  if (!s || !MOJIBAKE.test(s)) return s
  try {
    const bytes = Uint8Array.from([...s], (c) => c.charCodeAt(0) & 0xff)
    const out = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return out
  } catch {
    return s // Not the corruption we thought it was. Leave it alone.
  }
}

export function cleanCell(v) {
  if (v === null || v === undefined) return ''
  let s = repairMojibake(String(v))
  s = s.replace(/[  ]/g, ' ')
  // Private-use glyphs: Maps' icon font leaks these in as junk cells.
  s = [...s].filter((c) => !(c >= '' && c <= '')).join('')
  return s.trim()
}

// --------------------------------------------------------------- defect A

const TIME_RE = /\d{1,2}(:\d{2})?\s*(am|pm)\b|\d{1,2}:\d{2}/i

function makeVocab(cfg) {
  const lang = cfg.scrape_language || 'en'
  const status = (cfg.open_status_terms?.[lang] || []).map((t) => t.toLowerCase())
  const hours = (cfg.hours_terms?.[lang] || []).map((t) => t.toLowerCase())
  const separators = new Set(cfg.separator_glyphs || [])
  return {
    isSeparator: (s) =>
      separators.has(s) || [...s].every((c) => separators.has(c) || /\s/.test(c)),
    isStatus: (s) => status.includes(s.toLowerCase()),
    isHours: (s) => {
      const low = s.toLowerCase()
      return hours.some((t) => low.includes(t)) || TIME_RE.test(s)
    },
    stripPrefix: (s) => {
      let out = s
      while (out && separators.has(out[0])) out = out.slice(1).trim()
      return out
    },
  }
}

/**
 * Classify the unstable W4Efsd block by shape, never by position.
 *
 * Fields slide left when a listing lacks a chip, so one lead's address sits in
 * column 3 and the next lead's in column 6. Reading by index prints
 * "· Closes 7 pm" where an address belongs. First match wins; each cell is
 * consumed once.
 */
function classifyChips(cells, vocab, region) {
  const out = { phone: '', status: '', hours: '', address: '' }
  const leftover = []

  for (const raw of cells) {
    const s = vocab.stripPrefix(cleanCell(raw))
    if (!s || vocab.isSeparator(s)) continue
    if (!out.phone && parsePhone(s, region)) out.phone = s
    else if (!out.status && vocab.isStatus(s)) out.status = s
    else if (!out.hours && vocab.isHours(s)) out.hours = s
    else leftover.push(s)
  }

  if (leftover.length) {
    // Longest survivor is the address — a real address outruns stray chips.
    out.address = leftover.reduce((a, b) => (b.length > a.length ? b : a))
  }
  return out
}

// ------------------------------------------------------- defect D + PRD §6

// WhatsApp can plausibly work on these. FIXED_LINE_OR_MOBILE is included
// deliberately: several plans (the US notably) cannot tell the two apart, and
// excluding it would blank out most of a US scrape.
const WHATSAPP_TYPES = new Set(['MOBILE', 'FIXED_LINE_OR_MOBILE'])

function parsePhone(raw, region) {
  const s = cleanCell(raw)
  if (!s || !/\d/.test(s)) return null
  let num
  try {
    num = parsePhoneNumberFromString(s, s.startsWith('+') ? undefined : region)
  } catch {
    return null
  }
  if (!num || !num.isValid()) return null
  return num
}

export function phoneFields(raw, region) {
  const num = parsePhone(raw, region)
  if (!num) {
    return {
      whatsapp_number: '',
      whatsapp_ok: false,
      phone_raw: cleanCell(raw),
      phone_region: '',
      phone_display: '',
    }
  }
  const type = num.getType()
  return {
    whatsapp_number: num.number, // E.164
    whatsapp_ok: WHATSAPP_TYPES.has(type),
    phone_raw: cleanCell(raw),
    phone_region: num.country || '',
    // Grouped the way that number's own country groups it.
    phone_display: num.formatInternational(),
  }
}

// --------------------------------------------------------------- defect C

export function websiteFields(raw, adHosts) {
  const url = cleanCell(raw)
  if (!url) return { domain: '', website_url: '' }
  let host
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return { domain: '', website_url: '' }
  }
  if (!host || adHosts.has(host)) return { domain: '', website_url: '' }
  const display = host.startsWith('www.') ? host.slice(4) : host
  return { domain: display, website_url: url }
}

// --------------------------------------------------------------- defect E

/**
 * Return the review, or '' when this cell is not a review at all.
 *
 * The scrape puts two unrelated things in one column: a quoted customer review
 * and a bare Maps attribute chip ('On-site services'). The card renders this as
 * an italic quote, so letting an attribute through makes the UI claim a shop
 * *said* "On-site services". Only the quote mark separates them.
 */
function parseSnippet(raw) {
  const s = cleanCell(raw).replace(/\s+/g, ' ').trim()
  if (!s.startsWith('"')) return ''
  return s.replace(/^"+|"+$/g, '').trim()
}

export function parseReviewCount(raw) {
  const digits = cleanCell(raw).replace(/[^\d]/g, '')
  return digits ? parseInt(digits, 10) : null
}

export function parseRating(raw) {
  const s = cleanCell(raw).replace(',', '.')
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : null
}

/** Stable, Unicode-safe id. React's key — it must never drift. */
export function slugify(name, seen) {
  const ascii = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x00-\x7F]/g, '')
  let slug = ascii
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
  if (!slug) {
    // Non-Latin name with no transliteration — hash it. Stable and usable.
    let h = 0
    for (let i = 0; i < name.length; i++) h = (Math.imul(31, h) + name.charCodeAt(i)) | 0
    slug = 'x' + (h >>> 0).toString(16).padStart(8, '0')
  }
  const base = slug
  let n = 2
  while (seen.has(slug)) slug = `${base}-${n++}`
  seen.add(slug)
  return slug
}

// ------------------------------------------------------------------ public

export class ScrapeError extends Error {}

/** The hosts that are never a real website, as a lowercase Set. */
export function adHostsOf(config) {
  return new Set((config?.ad_link_hosts || []).map((h) => h.toLowerCase()))
}

/**
 * True when these CSV headers are a raw Maps scrape. Those go straight to cards
 * with no mapping step — the column mapper is for everything else. See Upload.
 */
export function isScrapeHeader(fields) {
  return REQUIRED.every((c) => fields.includes(c.key))
}

/**
 * Build one card from already-computed sub-fields. Both the scrape path
 * (leadsFromCsv) and the mapped-import path (lib/import.js) go through here, so
 * a card carries exactly the same fields no matter which door it came in by.
 *
 * `phone` is a phoneFields() result, `website` a websiteFields() result.
 */
export function assembleLead({
  id,
  businessName,
  ownerName = '',
  phone,
  website,
  category = '',
  address = '',
  rating = null,
  reviewCount = null,
  reviewSnippet = '',
  mapsUrl = '',
  instagramHandle = '',
  notes = '',
}) {
  return {
    id,
    businessName,
    ownerName,
    phoneE164: phone.whatsapp_number,
    phoneDisplay: phone.phone_display,
    waLink:
      phone.whatsapp_ok && phone.whatsapp_number
        ? `https://wa.me/${phone.whatsapp_number.replace('+', '')}`
        : '',
    whatsappOk: phone.whatsapp_ok,
    phoneRaw: phone.phone_raw,
    phoneRegion: phone.phone_region,
    domain: website.domain,
    websiteUrl: website.website_url,
    category,
    address,
    rating,
    reviewCount,
    reviewSnippet,
    mapsUrl,
    instagramHandle,
    notes,
  }
}

/** Parse a raw scrape CSV (text) into cards. Throws ScrapeError on a bad file. */
export function leadsFromCsv(text, { region, config }) {
  const parsed = Papa.parse(text, { header: true, skipEmptyLines: true })

  if (!parsed.meta?.fields?.length) {
    throw new ScrapeError('That file has no header row. Export the scrape as CSV and try again.')
  }
  const missing = REQUIRED.filter((c) => !parsed.meta.fields.includes(c.key))
  if (missing.length) {
    const what = missing.map((m) => m.label).join(' and ')
    throw new ScrapeError(
      `This does not look like a Google Maps scrape — it has no ${what} column. ` +
        `Use the CSV exactly as the scraper exported it, without renaming the headers.`,
    )
  }

  const vocab = makeVocab(config)
  const adHosts = adHostsOf(config)
  const seen = new Set()
  const leads = []

  for (const row of parsed.data) {
    const name = cleanCell(row[COL.name])
    if (!name) continue // nameless rows are scraper padding, not leads

    const chips = classifyChips(
      CHIPS.map((c) => row[c]),
      vocab,
      region,
    )
    // The phone has its own column, but shape-check anyway: if it is empty and a
    // chip parses as a number, take the chip.
    const phoneRaw = cleanCell(row[COL.phone]) || chips.phone
    const p = phoneFields(phoneRaw, region)
    const w = websiteFields(row[COL.website], adHosts)

    leads.push(
      assembleLead({
        id: slugify(name, seen),
        businessName: name,
        phone: p,
        website: w,
        category: cleanCell(row[COL.category]),
        address: chips.address,
        rating: parseRating(row[COL.rating]),
        reviewCount: parseReviewCount(row[COL.reviews]),
        reviewSnippet: parseSnippet(row[COL.snippet]),
        mapsUrl: cleanCell(row[COL.mapsUrl]),
      }),
    )
  }

  if (!leads.length) {
    throw new ScrapeError('No leads in that file — every row was missing a business name.')
  }
  return leads
}

/** Guess a starting region from the browser, so the picker opens somewhere sane. */
export function guessRegion() {
  const tag = navigator.languages?.[0] || navigator.language || ''
  try {
    return new Intl.Locale(tag).maximize().region || ''
  } catch {
    return ''
  }
}
