/**
 * Writes the sample spreadsheets under ../data/samples/ — the files you drop to
 * try the column mapper without owning a scrape.
 *
 *   node make_sample_sheets.mjs
 *
 * Three shapes on purpose:
 *   - clean headers that auto-map on sight            (sample-us-coffee)
 *   - awkward headers that need a hand in the mapper  (sample-uk-trades)
 *   - two columns and nothing else                    (sample-minimal)
 *
 * The numbers are documentation ranges (US 555-01xx, UK 020 7946 0xxx) plus
 * spare-format UK mobiles — all valid, reachable by nobody. Pick the country
 * noted per file.
 */
import * as XLSX from 'xlsx'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '..', 'data', 'samples')
mkdirSync(out, { recursive: true })

function write(name, rows) {
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'leads')
  const path = join(out, name)
  writeFileSync(path, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))
  console.log(`  wrote ${name}  (${rows.length - 1} leads)`)
}

// 1) Clean headers — everything auto-maps. Pick country: United States.
//    One row has no phone (a no-number card) and an Instagram instead.
write('sample-us-coffee.xlsx', [
  ['Business Name', 'Owner', 'Phone', 'Category', 'Address', 'Website', 'Rating', 'Reviews', 'Instagram', 'Notes'],
  ['Sunrise Roasters', 'Dana Ruiz', '(415) 555-0132', 'Coffee shop', '552 Valencia St, San Francisco', 'https://sunriseroasters.example', 4.7, 214, '@sunriseroasters', 'warm intro from Mia'],
  ['Blue Harbor Coffee', 'Sam Ortega', '(415) 555-0148', 'Cafe', '89 Pier Ave, Santa Monica', 'https://blueharbor.example', 4.5, 98, '@blueharborcoffee', ''],
  ['Foxtail Espresso Bar', '', '(212) 555-0177', 'Espresso bar', '12 Bleecker St, New York', '', 4.8, 431, '', 'asked to call after 3pm'],
  ['Meridian Coffee Co', 'Priya Nair', '(312) 555-0164', 'Coffee roaster', '220 W Lake St, Chicago', 'https://meridiancoffee.example', 4.6, 176, '@meridiancoffee', ''],
  ['Old Town Grind', 'Leo Park', '', 'Cafe', '5 Market Sq, Alexandria', 'https://oldtowngrind.example', 4.3, 62, '@oldtowngrind', 'no phone on listing — DM on Instagram'],
])

// 2) Awkward headers — phone, owner, website, rating, reviews auto-map, but you
//    map "Firm", "What they do" and "Where" by hand. Pick country: United Kingdom.
//    Two landlines land as "call only", the mobiles as WhatsApp.
write('sample-uk-trades.xlsx', [
  ['Firm', 'Owner/Manager', 'Best number', 'What they do', 'Where', 'Web', 'Google score', 'No. of reviews'],
  ['Camden Boiler Care', 'Tom Fielding', '07123 456789', 'Boiler & heating', '14 Kentish Town Rd, London', 'https://camdenboilercare.example', 4.8, 156],
  ['Riverside Plumbing', 'Aisha Khan', '020 7946 0321', 'Plumber', '9 Richmond Way, London', 'https://riversideplumbing.example', 4.6, 88],
  ['Halewood Electrics', 'Greg Doyle', '07911 123456', 'Electrician', '3 Speke Rd, Liverpool', '', 4.9, 203],
  ['Peak Roofing', '', '07508 234567', 'Roofer', '22 Buxton Rd, Manchester', 'https://peakroofing.example', 4.4, 51],
  ['Thames Locksmiths', 'Nadia Bell', '020 7946 0654', 'Locksmith', '77 Embankment, London', '', 4.7, 129],
])

// 3) The floor — a name and a number. The numbers are already international
//    (+…), so they parse the same whatever country you pick.
write('sample-minimal.xlsx', [
  ['Name', 'WhatsApp'],
  ['Aurora Studio', '+1 415 555 0170'],
  ['Nord Bakehouse', '+49 151 23456789'],
  ['Praia Ceramica', '+971 50 123 4567'],
  ['Café Central', '+55 11 96123 4567'],
  ['Atlas Tiles', '+44 7123 456789'],
])

console.log(`\n  samples -> ${out}\n`)
