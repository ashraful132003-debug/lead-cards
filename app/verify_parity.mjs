/**
 * Proves the browser cleaner and the Python cleaner agree, row for row.
 *
 * There are now two implementations of the same rules. That is a liability, not
 * a feature: if they drift, a CSV dropped on the page produces different cards
 * than the pipeline would have, and nobody finds out until a caller dials a
 * number that was parsed two different ways. This test is what makes the second
 * implementation safe to keep.
 *
 *   node verify_parity.mjs "../data/google (8).csv" ../leads.xlsx IN
 */
import { readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { leadsFromCsv } from './src/lib/clean.js'

const [csvPath, xlsxPath, region] = [
  process.argv[2] || '../data/google (8).csv',
  process.argv[3] || '../leads.xlsx',
  process.argv[4] || 'IN',
]

const config = JSON.parse(readFileSync('./public/config.json', 'utf8'))
const csv = readFileSync(csvPath, 'utf8')

const js = leadsFromCsv(csv, { region, config })

// XLSX.readFile needs the fs-bound build; read the bytes ourselves instead so
// this runs against the same browser build the app ships.
const book = XLSX.read(readFileSync(xlsxPath), { type: 'buffer' })
const py = XLSX.utils.sheet_to_json(book.Sheets.leads, { defval: '' })

console.log('\nBrowser cleaner vs pipeline cleaner — same CSV, same rules?\n')

const fails = []
const note = (msg) => fails.push(msg)

if (js.length !== py.length) {
  note(`row count: js=${js.length} py=${py.length}`)
}

// The fields a caller actually depends on. If these agree, the two cleaners are
// the same cleaner as far as anyone using this is concerned.
const FIELDS = [
  ['id', (l) => l.id, (r) => String(r.id)],
  ['business_name', (l) => l.businessName, (r) => String(r.business_name)],
  ['whatsapp_number', (l) => l.phoneE164, (r) => String(r.whatsapp_number || '')],
  ['whatsapp_ok', (l) => !!l.whatsappOk, (r) => String(r.whatsapp_ok).toUpperCase() === 'TRUE'],
  ['phone_region', (l) => l.phoneRegion || '', (r) => String(r.phone_region || '')],
  ['domain', (l) => l.domain, (r) => String(r.domain || '')],
  ['website_url', (l) => l.websiteUrl, (r) => String(r.website_url || '')],
  ['category', (l) => l.category, (r) => String(r.category || '')],
  ['address', (l) => l.address, (r) => String(r.address || '')],
  ['review_count', (l) => l.reviewCount ?? '', (r) => (r.review_count === '' ? '' : Number(r.review_count))],
  ['rating', (l) => l.rating ?? '', (r) => (r.rating === '' ? '' : Number(r.rating))],
  ['review_snippet', (l) => l.reviewSnippet, (r) => String(r.review_snippet || '')],
]

const mismatches = new Map()
const n = Math.min(js.length, py.length)

for (let i = 0; i < n; i++) {
  for (const [name, fromJs, fromPy] of FIELDS) {
    const a = fromJs(js[i])
    const b = fromPy(py[i])
    if (a !== b) {
      if (!mismatches.has(name)) mismatches.set(name, [])
      mismatches.get(name).push(`  row ${i + 1} ${js[i].businessName.slice(0, 26)}\n    js: ${JSON.stringify(a)}\n    py: ${JSON.stringify(b)}`)
    }
  }
}

for (const [name] of FIELDS) {
  const bad = mismatches.get(name) || []
  const ok = bad.length === 0
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name.padEnd(16)} ${ok ? `${n} rows identical` : `${bad.length} mismatch(es)`}`)
  if (!ok) {
    console.log(bad.slice(0, 3).join('\n'))
    note(name)
  }
}

console.log(`\n  rows: js=${js.length}  py=${py.length}`)
if (fails.length) {
  console.log(`\n  PARITY FAILED: ${[...new Set(fails)].join(', ')}\n`)
  process.exit(1)
}
console.log('\n  the two cleaners are the same cleaner\n')
