/**
 * Drives the upload feature the way a person actually uses it: open the app,
 * pick a country, drop a CSV, get cards.
 */
import { chromium } from 'playwright'
import { readFileSync, unlinkSync } from 'node:fs'
import * as XLSX from 'xlsx'

const URL = process.env.URL || 'http://localhost:5173/'
const fails = []
const check = (n, desc, ok, detail = '') => {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${String(n).padStart(3)}. ${desc}`)
  if (detail) String(detail).split('\n').forEach((l) => console.log(`           ${l}`))
  if (!ok) fails.push(n)
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
const errors = []
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', (e) => errors.push(String(e)))

await page.goto(URL, { waitUntil: 'networkidle' })

console.log('\nUpload — driven in Chromium\n')

// u1 — the front door is the drop zone, not an error
await page.waitForSelector('.dropzone', { timeout: 8000 })
const headline = await page.locator('.up-head h1').innerText()
check('u1', 'app opens on the drop zone when no deck is built', headline.length > 0,
  `headline: "${headline}"`)

// u2 — the country list is real and comes from libphonenumber, not a typed list
const opts = await page.locator('.up-region select option').count()
check('u2', 'country picker is populated from libphonenumber metadata', opts > 200,
  `${opts} countries in the picker`)

// u3 — a wrong file is refused with words a human can act on
await page.setInputFiles('.dropzone input[type=file]', {
  name: 'holiday-photos.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from('a,b,c\n1,2,3\n'),
})
await page.waitForSelector('.up-error', { timeout: 5000 })
const errText = await page.locator('.up-error').innerText()
// The message must be actionable *and* must not quote a scraper column name —
// "qBF1Pd is missing" tells the person holding the file precisely nothing.
check('u3', 'a non-scrape CSV is refused in words a human can act on',
  /Google Maps scrape/i.test(errText) && !/qBF1Pd|W4Efsd|UsdlK|hfpxzc/.test(errText),
  `"${errText}"`)

// u4 — the real scrape becomes cards
await page.selectOption('.up-region select', 'IN')
await page.setInputFiles('.dropzone input[type=file]', {
  name: 'google (8).csv',
  mimeType: 'text/csv',
  buffer: readFileSync('../data/google (8).csv'),
})
await page.waitForSelector('.card:not(.skeleton)', { timeout: 10000 })
const total = Number(await page.locator('.counter .total').innerText())
const name1 = await page.locator('.name').innerText()
check('u4', 'dropping the scrape produces the deck', total === 100,
  `${total} cards; first is "${name1}"`)

// u5 — the numbers survived the browser cleaner
await page.locator('.counter input').fill('2')
await page.locator('.counter input').press('Enter')
await page.waitForFunction(() => document.querySelectorAll('.card').length === 1)
const wa = await page.locator('.phone.wa .digits').innerText()
const href = await page.locator('.phone.wa').getAttribute('href')
check('u5', 'a WhatsApp number is parsed and linked from the browser cleaner',
  wa.replace(/\D/g, '') === '919845177451' && href === 'https://wa.me/919845177451',
  `${wa}  ->  ${href}`)

// u6 — a German scrape needs only the picker
await page.locator('.tools .tool').first().click()
await page.waitForSelector('.dropzone')
await page.selectOption('.up-region select', 'DE')
await page.setInputFiles('.dropzone input[type=file]', {
  name: 'demo-zahnarzt-berlin.csv',
  mimeType: 'text/csv',
  buffer: readFileSync('../data/demo-zahnarzt-berlin.csv'),
})
await page.waitForSelector('.card:not(.skeleton)', { timeout: 10000 })
const deName = await page.locator('.name').innerText()
const deNum = await page.locator('.phone .digits').innerText()
const deCat = await page.locator('.meta').innerText()
// The category is uppercased by CSS, so innerText comes back shouted — match
// case-insensitively rather than against the styling.
check('u6', 'a German dentist scrape works by changing only the country picker',
  deNum.replace(/\D/g, '') === '4915123456789' && /zahnarzt/i.test(deCat),
  `${deName}  ${deNum}  [${deCat.replace(/\n/g, ' · ')}]`)
await page.screenshot({ path: 'shot-upload-de.png' })

// u7 — the landline in that scrape is call-only, not a dead wa.me link
await page.locator('.counter input').fill('2')
await page.locator('.counter input').press('Enter')
await page.waitForFunction(() => document.querySelectorAll('.card').length === 1)
const telHref = await page.locator('.phone').getAttribute('href')
const telLabel = await page.locator('.phone .micro').innerText()
check('u7', 'a German landline is call-only, never a wa.me link',
  telHref.startsWith('tel:') && /call only/i.test(telLabel),
  `${telLabel} -> ${telHref}`)

// u8 — the Excel round trip: the download must be a real sheet in the §5 schema,
// or the "edit owner_name and feed it back" loop is broken.
const dl = page.waitForEvent('download', { timeout: 15000 })
await page.getByRole('button', { name: /Download cleaned/i }).click()
const download = await dl
const tmp = `./.dl-${Date.now()}.xlsx`
await download.saveAs(tmp)
const book = XLSX.read(readFileSync(tmp), { type: 'buffer' })
const rows = XLSX.utils.sheet_to_json(book.Sheets.leads, { defval: '' })
unlinkSync(tmp)

const EXPECTED = [
  'id', 'business_name', 'owner_name', 'whatsapp_number', 'whatsapp_ok',
  'phone_raw', 'phone_region', 'domain', 'website_url', 'category', 'address',
  'rating', 'review_count', 'review_snippet', 'maps_url', 'instagram_handle', 'notes',
]
const header = Object.keys(rows[0] || {})
const schemaOk = EXPECTED.every((c) => header.includes(c))
check('u8', 'Download produces a real .xlsx in the §5 schema',
  rows.length === 5 && schemaOk && String(rows[0].whatsapp_number) === '+4915123456789',
  `file: ${download.suggestedFilename()}\n` +
    `sheet "leads": ${rows.length} rows, ${header.length} columns\n` +
    `row 1: ${rows[0]?.business_name} / ${rows[0]?.whatsapp_number} / ok=${rows[0]?.whatsapp_ok}`)

check('js', 'no console errors', errors.length === 0, errors.slice(0, 3).join('\n') || 'clean')

await browser.close()
console.log()
if (fails.length) {
  console.log(`  ${fails.length} FAILED: ${fails.join(', ')}\n`)
  process.exit(1)
}
console.log('  upload works end to end\n')
