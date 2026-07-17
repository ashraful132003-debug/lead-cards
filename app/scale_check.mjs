/** Measures what a huge deck actually costs in the browser. */
import { chromium } from 'playwright'

const expected = Number(process.argv[2] || 0)
const URL = process.env.URL || 'http://localhost:5173/'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })

let bytes = 0
let requests = 0
page.on('response', async (r) => {
  if (!r.url().includes('/leads/')) return
  requests++
  try {
    bytes += (await r.body()).length
  } catch {}
})

const t0 = Date.now()
await page.goto(URL, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.card:not(.skeleton)')
const firstCard = Date.now() - t0

const total = Number(await page.locator('.counter .total').innerText())
const bytesAtStart = bytes
const reqAtStart = requests

// Jump to the far end of the deck — the worst case for a naive implementation.
const t1 = Date.now()
await page.locator('.counter input').fill(String(total))
await page.locator('.counter input').press('Enter')
await page.waitForFunction(() => {
  const c = document.querySelector('.card')
  return c && !c.classList.contains('skeleton')
})
const jumpToEnd = Date.now() - t1

// Count once the transition has settled: AnimatePresence legitimately holds the
// outgoing and incoming card together mid-flight.
await page.waitForFunction(() => document.querySelectorAll('.card').length === 1)
const domCards = await page.locator('.card').count()
const heapMB = await page.evaluate(() =>
  performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
)

console.log(`
  deck size            ${total.toLocaleString()} leads${expected && total !== expected ? `  (expected ${expected})` : ''}
  time to first card   ${firstCard} ms
  fetched to get there ${(bytesAtStart / 1024).toFixed(0)} KB over ${reqAtStart} request(s)
  jump 1 -> ${total}      ${jumpToEnd} ms
  total fetched         ${(bytes / 1024).toFixed(0)} KB over ${requests} request(s)
  cards in the DOM     ${domCards}
  JS heap              ${heapMB ? heapMB + ' MB' : 'n/a'}
`)

await browser.close()

const ok = total === expected && firstCard < 3000 && jumpToEnd < 3000 && domCards === 1
console.log(ok ? '  scales: constant cost per card turn\n' : '  SCALE CHECK FAILED\n')
process.exit(ok ? 0 : 1)
