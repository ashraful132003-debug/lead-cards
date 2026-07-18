/**
 * The master <-> spreadsheet bridge, for the "I keep it in Google Sheets" flow:
 *
 *   Export  — the whole master as one .xlsx you upload to / paste into Sheets.
 *   Import  — a sheet exported back out (CSV or xlsx) becomes the master again.
 *
 * The header row is how the app tells a master file apart from a fresh list of
 * leads to append (see isMasterFile), so the same drop zone handles both.
 */
import { leadId } from './master'

// The master schema. `assigned_to` is the person (Sahid/Anas/Ashraful);
// `owner_name` stays the business contact, kept distinct on purpose.
export const MASTER_COLUMNS = [
  'id',
  'part',
  'assigned_to',
  'status',
  'business_name',
  'owner_name',
  'whatsapp_number',
  'whatsapp_ok',
  'phone_display',
  'phone_raw',
  'phone_region',
  'domain',
  'website_url',
  'category',
  'address',
  'rating',
  'review_count',
  'review_snippet',
  'maps_url',
  'instagram_handle',
  'notes',
]

// The columns that mark a file as a master export rather than a raw lead list.
const MARKERS = ['id', 'assigned_to', 'status', 'business_name']

/** Does this header row look like a master export? */
export function isMasterFile(columns) {
  const set = new Set(columns.map((c) => String(c).trim().toLowerCase()))
  return MARKERS.every((m) => set.has(m))
}

const masterRow = (l) => ({
  id: l.id,
  part: l.part || '',
  assigned_to: l.owner || '',
  status: l.status || '',
  business_name: l.businessName || '',
  owner_name: l.ownerName || '',
  whatsapp_number: l.phoneE164 || '',
  whatsapp_ok: l.whatsappOk ? 'TRUE' : 'FALSE',
  phone_display: l.phoneDisplay || '',
  phone_raw: l.phoneRaw || '',
  phone_region: l.phoneRegion || '',
  domain: l.domain || '',
  website_url: l.websiteUrl || '',
  category: l.category || '',
  address: l.address || '',
  rating: l.rating ?? '',
  review_count: l.reviewCount ?? '',
  review_snippet: l.reviewSnippet || '',
  maps_url: l.mapsUrl || '',
  instagram_handle: l.instagramHandle || '',
  notes: l.notes || '',
})

const str = (v) => (v === null || v === undefined ? '' : String(v).trim())
const num = (v) => {
  const n = parseFloat(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** One master row (from a re-imported sheet) back into a master lead. */
export function rowToLead(row) {
  const get = (k) => str(row[k] ?? row[k.toUpperCase()] ?? '')
  const e164 = get('whatsapp_number')
  const ok = /^(true|1|yes)$/i.test(get('whatsapp_ok'))
  const businessName = get('business_name')
  const address = get('address')
  const lead = {
    businessName,
    ownerName: get('owner_name'),
    phoneE164: e164,
    phoneDisplay: get('phone_display') || e164,
    waLink: ok && e164 ? `https://wa.me/${e164.replace('+', '')}` : '',
    whatsappOk: ok,
    phoneRaw: get('phone_raw'),
    phoneRegion: get('phone_region'),
    domain: get('domain'),
    websiteUrl: get('website_url'),
    category: get('category'),
    address,
    rating: get('rating') ? num(get('rating')) : null,
    reviewCount: get('review_count') ? num(get('review_count')) : null,
    reviewSnippet: get('review_snippet'),
    mapsUrl: get('maps_url'),
    instagramHandle: get('instagram_handle'),
    notes: get('notes'),
    part: get('part'),
    owner: get('assigned_to').toLowerCase(),
    status: get('status').toLowerCase(),
  }
  // Trust the file's id if present, else derive it (keeps rows stable either way).
  lead.id = get('id') || leadId(lead)
  return lead
}

/** Rebuild the master from re-imported rows, dropping any duplicate ids. */
export function masterFromRows(rows) {
  const out = []
  const seen = new Set()
  for (const row of rows) {
    const lead = rowToLead(row)
    if (!lead.businessName || seen.has(lead.id)) continue
    seen.add(lead.id)
    out.push(lead)
  }
  return out
}

/** Download the whole master as one .xlsx (opens straight in Google Sheets). */
export async function exportMaster(leads, name = 'lead-master') {
  const XLSX = await import('xlsx')
  const sheet = XLSX.utils.json_to_sheet(leads.map(masterRow), { header: MASTER_COLUMNS })
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'master')
  XLSX.writeFile(book, `${name}.xlsx`)
}
