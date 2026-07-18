/**
 * Bring-your-own-spreadsheet import.
 *
 * A raw Maps scrape has fixed, cryptic column names and goes straight through
 * lib/clean.js. Any other sheet — your own CRM export, an Instantly list, a
 * hand-kept Excel file — comes through here: it is parsed to plain rows, the
 * columns are guessed against the card's fields, and the human confirms the
 * mapping before a single card is built.
 *
 * The field work (phones, websites, ids) is the *same* code the scrape path
 * uses, imported from lib/clean.js — a mapped row and a scraped row become the
 * same shape of card. Nothing here knows a country or a niche.
 */
import Papa from 'papaparse'
import {
  ScrapeError,
  adHostsOf,
  assembleLead,
  cleanCell,
  parseRating,
  parseReviewCount,
  phoneFields,
  slugify,
  websiteFields,
} from './clean'

/**
 * The fields a card can carry, in the order they are offered in the mapper.
 * `businessName` is the only must-have — a name and a number is already a
 * useful card. `aliases` are only for the opening guess; every choice is the
 * human's to override.
 */
export const IMPORT_FIELDS = [
  {
    key: 'businessName',
    label: 'Business name',
    required: true,
    hint: 'The headline on every card',
    aliases: [
      'business name', 'business', 'company', 'company name', 'name', 'shop',
      'store', 'listing', 'title', 'organisation', 'organization',
    ],
  },
  {
    key: 'phone',
    label: 'Phone / WhatsApp',
    hint: 'Any format — read for the country you picked',
    aliases: [
      'whatsapp', 'whats app', 'wa', 'phone', 'phone number', 'mobile',
      'mobile number', 'number', 'contact', 'contact number', 'telephone',
      'tel', 'cell', 'msisdn',
    ],
  },
  {
    key: 'ownerName',
    label: 'Owner / contact',
    hint: 'The person to ask for',
    aliases: [
      'owner', 'owner name', 'contact name', 'contact person', 'person', 'poc',
      'manager', 'director', 'proprietor', 'point of contact',
    ],
  },
  {
    key: 'category',
    label: 'Category',
    hint: 'What they do',
    aliases: [
      'category', 'type', 'industry', 'niche', 'segment', 'sector',
      'business type', 'trade',
    ],
  },
  {
    key: 'address',
    label: 'Address',
    hint: 'Shown beneath the number',
    aliases: ['address', 'location', 'street', 'area', 'city', 'full address', 'place'],
  },
  {
    key: 'website',
    label: 'Website',
    hint: 'Ad and tracking links are dropped',
    aliases: [
      'website', 'web site', 'url', 'site', 'web', 'domain', 'homepage',
      'home page', 'link',
    ],
  },
  {
    key: 'rating',
    label: 'Rating',
    hint: 'A number like 4.6',
    aliases: ['rating', 'stars', 'star rating', 'score', 'avg rating', 'average rating'],
  },
  {
    key: 'reviewCount',
    label: 'Reviews (count)',
    hint: 'How many reviews',
    aliases: [
      'reviews', 'review count', 'reviews count', 'ratings count',
      'number of reviews', 'total reviews', 'no of reviews',
    ],
  },
  {
    key: 'reviewSnippet',
    label: 'Review / quote',
    hint: 'One line shown on the card',
    aliases: ['review', 'snippet', 'quote', 'testimonial', 'feedback'],
  },
  {
    key: 'mapsUrl',
    label: 'Maps link',
    hint: 'Opens the listing in Google Maps',
    aliases: [
      'maps', 'maps url', 'maps link', 'google maps', 'map link', 'map',
      'gmaps', 'directions',
    ],
  },
  {
    key: 'instagramHandle',
    label: 'Instagram',
    hint: 'Handle or profile URL',
    aliases: ['instagram', 'insta', 'ig', 'instagram handle', 'ig handle', 'instagram url'],
  },
  {
    key: 'notes',
    label: 'Notes',
    hint: 'Your own notes, kept as-is',
    aliases: ['notes', 'note', 'remarks', 'remark', 'memo', 'comment', 'comments'],
  },
]

export const REQUIRED_FIELDS = IMPORT_FIELDS.filter((f) => f.required)

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * Guess a column for each field. Greedy: score every (field, column) pair, then
 * hand out the highest-scoring matches first so a column is claimed once, by its
 * most confident field. The result seeds the mapper — never the last word.
 */
export function guessMapping(columns) {
  const heads = columns
    .map((c) => {
      const n = norm(c)
      const toks = n ? n.split(' ') : []
      return { raw: c, n, toks, set: new Set(toks) }
    })
    .filter((h) => h.n)
  const pairs = []
  for (const field of IMPORT_FIELDS) {
    // Earlier aliases are the more canonical name, so a header that hits one
    // outranks a header that only hits a synonym. That is what makes "Phone"
    // beat an ambiguous "Contact" for the phone field. Matching is whole-word,
    // never raw substring — otherwise a one-letter header "a" would match every
    // alias that merely contains the letter a.
    field.aliases.forEach((aliasRaw, ai) => {
      const a = norm(aliasRaw)
      const at = a.split(' ')
      for (const h of heads) {
        let score = 0
        if (h.n === a) score = 100 - ai
        else if (at.every((t) => h.set.has(t))) score = 70 - ai * 0.5 // alias is a whole-word run of the header
        else if (h.toks.every((t) => at.includes(t))) score = 55 - ai * 0.5 // header is a whole-word run of the alias
        else if (at.some((t) => t.length >= 3 && h.set.has(t))) score = 30 - ai * 0.2
        if (score > 0) pairs.push({ field: field.key, col: h.raw, score })
      }
    })
  }
  pairs.sort((a, b) => b.score - a.score)

  const mapping = {}
  const used = new Set()
  for (const p of pairs) {
    if (mapping[p.field] || used.has(p.col)) continue
    mapping[p.field] = p.col
    used.add(p.col)
  }
  for (const field of IMPORT_FIELDS) if (!mapping[field.key]) mapping[field.key] = ''
  return mapping
}

/** A handle, a bare @handle, or a full profile URL — stored as one @handle. */
function cleanInstagram(raw) {
  const s = cleanCell(raw)
  if (!s) return ''
  const m = s.match(/instagram\.com\/([^/?#]+)/i)
  const handle = (m ? m[1] : s).replace(/^@+/, '').trim()
  return handle ? '@' + handle : ''
}

/** Read a spreadsheet file into { columns, rows }. xlsx is fetched on demand. */
export async function parseFile(file) {
  const name = file.name || 'file'
  const bytes = new Uint8Array(await file.arrayBuffer())
  // Decide by content as well as name: an xlsx is a ZIP, so it starts with "PK".
  // That way a downloaded master with a stripped extension still parses right.
  const looksXlsx = /\.xlsx?$/i.test(name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)

  if (looksXlsx) {
    // ~400 KB. Only loaded the moment someone actually drops a workbook.
    const XLSX = await import('xlsx')
    const book = XLSX.read(bytes, { type: 'array' })
    const sheet = book.Sheets[book.SheetNames[0]]
    if (!sheet) throw new ScrapeError('That workbook has no sheets.')
    // header:1 keeps the real column order, blank cells and all; row 0 is the header.
    const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: '' })
    if (!grid.length) throw new ScrapeError('That sheet is empty.')
    const columns = grid[0].map((c, i) => String(c).trim() || `Column ${i + 1}`)
    const rows = grid.slice(1).map((r) => {
      const o = {}
      columns.forEach((c, i) => {
        o[c] = r[i] ?? ''
      })
      return o
    })
    return { columns, rows, fileName: name, isCsv: false, text: '' }
  }

  const text = new TextDecoder('utf-8').decode(bytes)
  const parsed = Papa.parse(text, { header: true, skipEmptyLines: true })
  const columns = parsed.meta?.fields || []
  if (!columns.length) {
    throw new ScrapeError('That file has no header row. Give the columns names and try again.')
  }
  return { columns, rows: parsed.data, fileName: name, isCsv: true, text }
}

/** Build cards from mapped rows. Same field code as the scrape path. */
export function leadsFromRows(rows, mapping, { region, config }) {
  const adHosts = adHostsOf(config)
  const seen = new Set()
  const leads = []
  const at = (row, key) => (mapping[key] ? cleanCell(row[mapping[key]]) : '')

  for (const row of rows) {
    const name = at(row, 'businessName')
    if (!name) continue // a row with no name is not a lead
    leads.push(
      assembleLead({
        id: slugify(name, seen),
        businessName: name,
        ownerName: at(row, 'ownerName'),
        phone: phoneFields(mapping.phone ? row[mapping.phone] : '', region),
        website: websiteFields(mapping.website ? row[mapping.website] : '', adHosts),
        category: at(row, 'category'),
        address: at(row, 'address'),
        rating: parseRating(at(row, 'rating')),
        reviewCount: parseReviewCount(at(row, 'reviewCount')),
        // A person's own sheet has plain text here, not the scrape's
        // quoted-review-vs-attribute ambiguity, so it is taken as written.
        reviewSnippet: at(row, 'reviewSnippet'),
        mapsUrl: at(row, 'mapsUrl'),
        instagramHandle: cleanInstagram(mapping.instagramHandle ? row[mapping.instagramHandle] : ''),
        notes: at(row, 'notes'),
      }),
    )
  }

  if (!leads.length) {
    throw new ScrapeError(
      'No rows had a business name in the column you mapped. Check the Business name row.',
    )
  }
  return leads
}
