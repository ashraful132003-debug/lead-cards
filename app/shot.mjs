/** Screenshots a few specific cards so the composition can actually be looked at. */
import { chromium } from 'playwright'

const URL = process.env.URL || 'http://localhost:5173/'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } })
await page.goto(URL, { waitUntil: 'networkidle' })
await page.waitForSelector('.card:not(.skeleton)')

const shots = process.argv.slice(2)
const targets = shots.length ? shots : ['3', '1', '13', '26']

for (const n of targets) {
  await page.locator('.counter input').fill(n)
  await page.locator('.counter input').press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1)
  await page.waitForTimeout(420)
  await page.screenshot({ path: `shot-${n}.png` })
}

await browser.close()
console.log('wrote ' + targets.map((n) => `shot-${n}.png`).join(', '))
