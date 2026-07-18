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

// The country picker is now a custom combobox, so a person (and this test)
// opens it and clicks a country rather than driving a native <select>.
async function pickCountry(page, code) {
  await page.locator('.cs-trigger').first().click()
  const opt = page.locator(`.cs-option[data-code="${code}"]`)
  await opt.scrollIntoViewIfNeeded()
  await opt.click()
}

// Every dropped batch now names a part before it joins the master.
async function addBatch(page, label) {
  await page.waitForSelector('.part-prompt', { timeout: 8000 })
  await page.locator('.part-input').fill(label)
  await page.locator('.part-add').click()
  await page.waitForSelector('.card:not(.skeleton)', { timeout: 10000 })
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
await page.locator('.cs-trigger').click()
const opts = await page.locator('.cs-option').count()
check('u2', 'country picker is populated from libphonenumber metadata', opts > 200,
  `${opts} countries in the picker`)
await page.keyboard.press('Escape')

// u3 — any non-scrape file opens the column mapper (the bring-your-own-sheet
// path), and it never surfaces a raw scraper column name to the person mapping.
await page.setInputFiles('.dropzone input[type=file]', {
  name: 'my-list.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from('a,b,c\n1,2,3\n'),
})
await page.waitForSelector('.mapper', { timeout: 5000 })
const mapperText = await page.locator('.mapper').innerText()
const buildDisabled = await page.locator('.map-build').isDisabled()
check('u3', 'a non-scrape file opens the mapper; Build is gated on a business-name column',
  buildDisabled && !/qBF1Pd|W4Efsd|UsdlK|hfpxzc/.test(mapperText),
  `build disabled until business name mapped: ${buildDisabled}`)
await page.locator('.map-back').click()
await page.waitForSelector('.dropzone')

// u4 — the real scrape becomes cards, appended to the master under a part
await pickCountry(page, 'IN')
await page.setInputFiles('.dropzone input[type=file]', {
  name: 'google (8).csv',
  mimeType: 'text/csv',
  buffer: readFileSync('../data/google (8).csv'),
})
await addBatch(page, 'India batch')
const total = Number(await page.locator('.counter .total').innerText())
const name1 = await page.locator('.name').innerText()
check('u4', 'dropping the scrape appends the deck under its part', total === 100,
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
await pickCountry(page, 'DE')
await page.setInputFiles('.dropzone input[type=file]', {
  name: 'demo-zahnarzt-berlin.csv',
  mimeType: 'text/csv',
  buffer: readFileSync('../data/demo-zahnarzt-berlin.csv'),
})
await addBatch(page, 'Berlin batch')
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

// u8 — the master export: one deduped sheet carrying every batch, with the
// part / owner (assigned_to) / status columns that make the Google-Sheet loop work.
const dl = page.waitForEvent('download', { timeout: 15000 })
await page.getByRole('button', { name: /Export master/i }).click()
const download = await dl
const tmp = `./.dl-${Date.now()}.xlsx`
await download.saveAs(tmp)
// Windows can briefly hold a just-written download (AV scan) — retry the read.
async function readWhenReady(p, tries = 20) {
  for (let i = 0; i < tries; i++) {
    try {
      return readFileSync(p)
    } catch (e) {
      if (i === tries - 1) throw e
      await new Promise((r) => setTimeout(r, 150))
    }
  }
}
const book = XLSX.read(await readWhenReady(tmp), { type: 'buffer' })
const rows = XLSX.utils.sheet_to_json(book.Sheets.master, { defval: '' })
try {
  unlinkSync(tmp)
} catch {
  /* AV may still hold it; harmless, it's a temp file */
}

const EXPECTED = [
  'id', 'part', 'assigned_to', 'status', 'business_name', 'whatsapp_number',
  'whatsapp_ok', 'address',
]
const header = Object.keys(rows[0] || {})
const schemaOk = EXPECTED.every((c) => header.includes(c))
const hasGerman = rows.some((r) => String(r.whatsapp_number) === '+4915123456789')
const parts = new Set(rows.map((r) => r.part))
check('u8', 'Export master is one deduped .xlsx with part/owner/status columns',
  rows.length === 105 && schemaOk && hasGerman && parts.has('India batch') && parts.has('Berlin batch'),
  `file: ${download.suggestedFilename()}\n` +
    `sheet "master": ${rows.length} rows, ${header.length} columns; parts: ${[...parts].join(', ')}`)

// u9 — an Excel workbook of your own opens the mapper with the obvious columns
// already matched. This is the whole point of the mapper: no renaming headers.
await page.locator('.tools .tool').first().click()
await page.waitForSelector('.dropzone')
await pickCountry(page, 'US')

const sheet = XLSX.utils.aoa_to_sheet([
  ['Business Name', 'Contact', 'Phone', 'Category', 'Website', 'Notes'],
  ['Sunrise Cafe', 'Dana', '(415) 555-2671', 'Coffee shop', 'https://sunrise.example', 'left a voicemail'],
  ['Harbor Books', 'Lee', '', 'Bookshop', '', ''],
])
const wb = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1')
await page.setInputFiles('.dropzone input[type=file]', {
  name: 'my-leads.xlsx',
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }),
})
await page.waitForSelector('.mapper', { timeout: 8000 })
const bnCol = await page.locator('.map-select[data-field="businessName"]').inputValue()
const phCol = await page.locator('.map-select[data-field="phone"]').inputValue()
check('u9', 'an .xlsx opens the mapper with business name + phone auto-matched',
  bnCol === 'Business Name' && phCol === 'Phone', `business -> ${bnCol};  phone -> ${phCol}`)

// u10 — confirming the mapping appends the batch, phones parsed for the picked country
await page.locator('.map-build').click()
await addBatch(page, 'US batch')
const xName = await page.locator('.name').innerText()
const xTotal = Number(await page.locator('.counter .total').innerText())
const xWa = await page.locator('.phone.wa .digits').innerText()
const xWaHref = await page.locator('.act-wa').getAttribute('href')
check('u10', 'the mapped workbook appends WhatsApp-parsed leads + an Open-in-WhatsApp button',
  xName === 'Sunrise Cafe' && xTotal === 2 && xWa.replace(/\D/g, '') === '14155552671' &&
    xWaHref === 'https://wa.me/14155552671',
  `${xTotal} cards; first "${xName}"  ${xWa}  ->  ${xWaHref}`)

check('js', 'no console errors', errors.length === 0, errors.slice(0, 3).join('\n') || 'clean')

await browser.close()
console.log()
if (fails.length) {
  console.log(`  ${fails.length} FAILED: ${fails.join(', ')}\n`)
  process.exit(1)
}
console.log('  upload works end to end\n')
