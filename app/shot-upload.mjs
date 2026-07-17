import { chromium } from 'playwright'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
await page.goto(process.env.URL || 'http://localhost:5173/', { waitUntil: 'networkidle' })
await page.waitForSelector('.dropzone')
await page.screenshot({ path: 'shot-dropzone.png' })

const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
const mp = await m.newPage()
await mp.goto(process.env.URL || 'http://localhost:5173/', { waitUntil: 'networkidle' })
await mp.waitForSelector('.dropzone')
await mp.screenshot({ path: 'shot-dropzone-mobile.png' })

await browser.close()
console.log('wrote shot-dropzone.png, shot-dropzone-mobile.png')
