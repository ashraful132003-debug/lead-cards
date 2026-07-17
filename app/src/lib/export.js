// xlsx is ~400 KB and is only needed the moment someone clicks Download. Loading
// it up front would put the Excel writer in front of the first card, which is
// the one thing this app is for. Imported on demand instead.

// The §5 schema, in order. The file this produces is the same shape clean.py
// writes, so it can be edited by hand and fed straight back to the pipeline.
const COLUMNS = [
  'id',
  'business_name',
  'owner_name',
  'whatsapp_number',
  'whatsapp_ok',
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

const toRow = (l) => ({
  id: l.id,
  business_name: l.businessName,
  owner_name: l.ownerName || '',
  whatsapp_number: l.phoneE164,
  whatsapp_ok: l.whatsappOk ? 'TRUE' : 'FALSE',
  phone_raw: l.phoneRaw || '',
  phone_region: l.phoneRegion || '',
  domain: l.domain,
  website_url: l.websiteUrl,
  category: l.category,
  address: l.address,
  rating: l.rating ?? '',
  review_count: l.reviewCount ?? '',
  review_snippet: l.reviewSnippet,
  maps_url: l.mapsUrl,
  instagram_handle: l.instagramHandle || '',
  notes: l.notes || '',
})

export async function exportXlsx(leads, sourceName = 'scrape.csv') {
  const XLSX = await import('xlsx')

  const rows = leads.map(toRow)
  const sheet = XLSX.utils.json_to_sheet(rows, { header: COLUMNS })

  // Widths chosen so the columns a human actually edits are readable on open.
  sheet['!cols'] = [
    { wch: 26 }, { wch: 34 }, { wch: 16 }, { wch: 17 }, { wch: 12 },
    { wch: 15 }, { wch: 6 }, { wch: 24 }, { wch: 34 }, { wch: 26 },
    { wch: 40 }, { wch: 7 }, { wch: 8 }, { wch: 46 }, { wch: 40 },
    { wch: 18 }, { wch: 28 },
  ]

  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'leads')

  const base = sourceName.replace(/\.[^.]+$/, '') || 'leads'
  XLSX.writeFile(book, `${base}-leads.xlsx`)
}
