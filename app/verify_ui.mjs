/**
 * Drives the real app in a real browser and checks PRD §9 criteria 16-24.
 *
 *   node verify_ui.mjs            (dev server must be running on :5173)
 */
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

const URL = process.env.URL || 'http://localhost:5173/'
const CSV = process.env.CSV || '../data/google (8).csv'
const fails = []

const check = (n, desc, ok, detail = '') => {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${String(n).padStart(3)}. ${desc}`)
  if (detail) String(detail).split('\n').forEach((l) => console.log(`           ${l}`))
  if (!ok) fails.push(n)
}

const browser = await chromium.launch()

// ---------------------------------------------------------------- main pass
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const consoleErrors = []
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
page.on('pageerror', (e) => consoleErrors.push(String(e)))

/** Pick a country in the custom combobox the way a person does. */
async function pickCountry(p, code) {
  await p.locator('.cs-trigger').first().click()
  const opt = p.locator(`.cs-option[data-code="${code}"]`)
  await opt.scrollIntoViewIfNeeded()
  await opt.click()
}

/** Get to a deck by whichever door is open: an existing master, or the drop zone. */
async function openDeck(p) {
  await p.goto(URL, { waitUntil: 'networkidle' })
  await p.waitForSelector('.card:not(.skeleton), .dropzone', { timeout: 10000 })
  if (await p.locator('.dropzone').count()) {
    await pickCountry(p, 'IN')
    await p.setInputFiles('.dropzone input[type=file]', {
      name: 'google (8).csv',
      mimeType: 'text/csv',
      buffer: readFileSync(CSV),
    })
    // A dropped batch names its part before it joins the master.
    await p.waitForSelector('.part-prompt', { timeout: 8000 })
    await p.locator('.part-input').fill('Sample')
    await p.locator('.part-add').click()
  }
  await p.waitForSelector('.card:not(.skeleton)', { timeout: 15000 })
}

await openDeck(page)

console.log('\nPRD §9 — interface, driven in Chromium\n')

const total = Number(await page.locator('.counter .total').innerText())

// 16 -----------------------------------------------------------------------
const firstName = await page.locator('.name').innerText()
await page.locator('[aria-label="Next lead"]').click()
await page.waitForTimeout(450)
const secondName = await page.locator('.name').innerText()
const counterNow = await page.locator('.counter input').inputValue()
const oneCard = await page.locator('.card').count()

check(
  16,
  'one card per row, arrows advance, counter accurate',
  firstName !== secondName && counterNow === '2' && oneCard === 1 && total === 100,
  `card 1 "${firstName.slice(0, 30)}" -> card 2 "${secondName.slice(0, 30)}"\n` +
    `counter reads ${counterNow} / ${total}, cards in DOM: ${oneCard}`,
)

// 19 — no wrap at the ends -------------------------------------------------
await page.locator('.counter input').fill('1')
await page.locator('.counter input').press('Enter')
await page.waitForTimeout(400)
const leftAtStart = await page.locator('[aria-label="Previous lead"]').isDisabled()
const rightAtStart = await page.locator('[aria-label="Next lead"]').isDisabled()

await page.locator('.counter input').fill(String(total))
await page.locator('.counter input').press('Enter')
await page.waitForTimeout(400)
const leftAtEnd = await page.locator('[aria-label="Previous lead"]').isDisabled()
const rightAtEnd = await page.locator('[aria-label="Next lead"]').isDisabled()

check(
  19,
  'arrows disabled at both ends, deck does not wrap',
  leftAtStart && !rightAtStart && !leftAtEnd && rightAtEnd,
  `at card 1   prev=${leftAtStart ? 'disabled' : 'ENABLED'}  next=${rightAtStart ? 'DISABLED' : 'enabled'}\n` +
    `at card ${total} prev=${leftAtEnd ? 'DISABLED' : 'enabled'}  next=${rightAtEnd ? 'disabled' : 'ENABLED'}`,
)

// 17 + 18 + 20 + 22 — walk the whole deck ---------------------------------
await page.locator('.counter input').fill('1')
await page.locator('.counter input').press('Enter')
await page.waitForTimeout(400)

const heights = new Set()
const overflow = []
const gapReports = []
let checkedNoWebsite = 0
let waLinkOk = true
let waLinkSample = ''
let greenLeaks = []
let hadSkeleton = false

for (let i = 0; i < total; i++) {
  await page.locator('.counter input').fill(String(i + 1))
  await page.locator('.counter input').press('Enter')
  await page.waitForFunction((n) => {
    const el = document.querySelector('.counter input')
    return el && el.value === String(n)
  }, i + 1)
  if (await page.locator('.card.skeleton').count()) hadSkeleton = true
  // AnimatePresence legitimately holds the outgoing and incoming card together
  // mid-transition. Measure once the deck has settled to exactly one.
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1)

  const card = page.locator('.card').first()
  const box = await card.boundingBox()
  heights.add(Math.round(box.height))

  // Shrinking the card to kill dead space must not start clipping the fullest
  // leads. Overflow is hidden, so this would fail silently and look fine.
  const clipped = await page.evaluate(() => {
    const c = document.querySelector('.card')
    return c.scrollHeight - c.clientHeight
  })
  if (clipped > 1) overflow.push(`card ${i + 1}: content overflows by ${clipped}px`)

  // 17 — a lead with no website must show no domain line and leave no hole.
  const hasDomain = (await page.locator('.domain').count()) > 0
  if (!hasDomain) {
    checkedNoWebsite++
    const holes = await page.evaluate(() => {
      const hero = document.querySelector('.card-hero')
      return [...hero.children].filter(
        (el) => el.getBoundingClientRect().height === 0 || !el.textContent.trim(),
      ).length
    })
    if (holes) gapReports.push(`card ${i + 1}: ${holes} empty element(s) in hero`)
  }

  // 18 — the wa.me link must carry exactly the digits of the shown number.
  const wa = page.locator('.phone.wa')
  if (await wa.count()) {
    const href = await wa.getAttribute('href')
    const shown = (await wa.locator('.digits').innerText()).replace(/\D/g, '')
    const inHref = (href.match(/wa\.me\/(\d+)/) || [])[1]
    if (inHref !== shown) {
      waLinkOk = false
      gapReports.push(`card ${i + 1}: wa.me/${inHref} but shows ${shown}`)
    }
    if (!waLinkSample) waLinkSample = `${href}  (shows ${await wa.locator('.digits').innerText()})`
  }

  // A tel: card must never carry a wa.me link — that would open a dead chat.
  const tel = page.locator('.phone.tel')
  if (await tel.count()) {
    const href = await tel.getAttribute('href')
    if (!href.startsWith('tel:')) {
      waLinkOk = false
      gapReports.push(`card ${i + 1}: call-only card links to ${href}`)
    }
  }

  // 22 — the accent must appear only on the WhatsApp affordances (the number and
  // the explicit "WhatsApp" button) and nowhere else.
  const leaks = await page.evaluate(() => {
    const target = [37, 211, 102] // #25D366
    const near = (c) => {
      const m = c.match(/\d+/g)
      if (!m) return false
      return target.every((t, i) => Math.abs(Number(m[i]) - t) < 26)
    }
    const isWa = (el) => el.closest('.phone.wa') || el.closest('.act-wa')
    const out = []
    for (const el of document.querySelectorAll('.card *, .card')) {
      const s = getComputedStyle(el)
      for (const prop of ['color', 'backgroundColor', 'borderTopColor', 'fill']) {
        const v = s[prop]
        if (v && near(v) && !isWa(el)) {
          out.push(`${el.className || el.tagName}.${prop}=${v}`)
        }
      }
    }
    return out
  })
  greenLeaks.push(...leaks)
}

check(
  17,
  'a card with no website shows no domain line and no empty gap',
  gapReports.filter((g) => g.includes('hero')).length === 0 && checkedNoWebsite > 0,
  `${checkedNoWebsite} of ${total} leads have no website; ` +
    `${gapReports.filter((g) => g.includes('hero')).length} left a hole`,
)

check(18, 'every wa.me link matches the number shown on its card', waLinkOk,
  gapReports.filter((g) => g.includes('wa.me') || g.includes('call-only')).join('\n') ||
    `sample: ${waLinkSample}`)

check(
  20,
  'card height identical across all cards — no layout jump',
  heights.size === 1,
  `${total} cards walked, distinct heights: ${[...heights].join(', ')}px`,
)

check('20b', 'no card clips its own content at that fixed height', overflow.length === 0,
  overflow.slice(0, 4).join('\n') || 'the fullest lead still fits')

check(22, 'the accent green appears only on the WhatsApp affordance',
  greenLeaks.length === 0,
  greenLeaks.length ? [...new Set(greenLeaks)].slice(0, 5).join('\n') : 'no leaks across the deck')

// 21 — tabular figures, measured rather than assumed ----------------------
const tab = await page.evaluate(() => {
  const el = document.querySelector('.phone .digits')
  const cs = getComputedStyle(el)
  const c = document.createElement('canvas').getContext('2d')
  c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  // Canvas ignores font-variant-numeric, so measure in the DOM instead.
  const probe = document.createElement('span')
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;
    font:${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize}/${cs.lineHeight} ${cs.fontFamily};
    font-variant-numeric:${cs.fontVariantNumeric};
    font-feature-settings:${cs.fontFeatureSettings};
    letter-spacing:${cs.letterSpacing};`
  document.body.appendChild(probe)
  const w = (s) => { probe.textContent = s; return probe.getBoundingClientRect().width }
  const ones = w('1111111111')
  const eights = w('8888888888')
  const mixed = w('1478203695')
  probe.remove()
  return { variant: cs.fontVariantNumeric, family: cs.fontFamily.split(',')[0], ones, eights, mixed }
})
const widthsEqual =
  Math.abs(tab.ones - tab.eights) < 0.5 && Math.abs(tab.ones - tab.mixed) < 0.5
check(21, 'digits are truly tabular — every digit the same advance width', widthsEqual,
  `variant=${tab.variant}  face=${tab.family}\n` +
    `'1111111111'=${tab.ones.toFixed(2)}px  '8888888888'=${tab.eights.toFixed(2)}px  ` +
    `'1478203695'=${tab.mixed.toFixed(2)}px`)

// 24 — keyboard reach + visible focus -------------------------------------
const focusRun = await page.evaluate(async () => {
  const seen = []
  document.body.focus()
  return seen
})
await page.locator('.counter input').fill('2')
await page.locator('.counter input').press('Enter')
await page.waitForTimeout(350)

const reachable = []
await page.keyboard.press('Tab')
for (let i = 0; i < 10; i++) {
  const info = await page.evaluate(() => {
    const el = document.activeElement
    if (!el || el === document.body) return null
    const s = getComputedStyle(el)
    return {
      tag: el.tagName.toLowerCase(),
      label: el.getAttribute('aria-label') || el.className || el.textContent?.trim().slice(0, 18),
      outline: `${s.outlineStyle} ${s.outlineWidth}`,
      hasRing: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0,
    }
  })
  if (info) reachable.push(info)
  await page.keyboard.press('Tab')
}
const interactive = reachable.filter((r) => ['a', 'button', 'input'].includes(r.tag))
const allRinged = interactive.length > 0 && interactive.every((r) => r.hasRing)
check(24, 'every interactive element is keyboard-reachable with a visible focus ring',
  allRinged && interactive.length >= 4,
  interactive.map((r) => `${r.tag.padEnd(7)} ${String(r.label).slice(0, 26).padEnd(28)} outline: ${r.outline}`).join('\n'))

// arrow keys move the deck
await page.locator('.card').first().click({ position: { x: 5, y: 5 } })
const before = await page.locator('.counter input').inputValue()
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(350)
const after = await page.locator('.counter input').inputValue()
check('24b', 'arrow keys move the deck', Number(after) === Number(before) + 1,
  `${before} -> ${after} on ArrowRight`)

await page.screenshot({ path: 'shot-desktop.png' })

// ---------------------------------------------------- 23: reduced motion
const rm = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } })
const rmPage = await rm.newPage()
await openDeck(rmPage)
await rmPage.locator('[aria-label="Next lead"]').click()
await rmPage.waitForTimeout(30) // mid-flight for a spring; already settled if honoured
const mid = await rmPage.evaluate(() => {
  const el = document.querySelector('.slide')
  const t = getComputedStyle(el).transform
  if (!t || t === 'none') return 0
  const m = t.match(/matrix\(([^)]+)\)/)
  return m ? Math.abs(parseFloat(m[1].split(',')[4])) : 0
})
const dragOff = await rmPage.evaluate(() => !!document.querySelector('.slide')?.style.touchAction)
check(23, 'prefers-reduced-motion: no slide, transition is instant', mid < 1,
  `30ms after advancing, card x-offset = ${mid.toFixed(2)}px (a spring would still be in flight)`)

// ------------------------------------------------------------- mobile pass
const mob = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
})
const m = await mob.newPage()
await openDeck(m)

const noHScroll = await m.evaluate(
  () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
)
const targets = await m.evaluate(() =>
  [...document.querySelectorAll('button, a')].map((el) => {
    const r = el.getBoundingClientRect()
    return { k: el.getAttribute('aria-label') || el.className, h: Math.round(r.height) }
  }),
)
const small = targets.filter((t) => t.h < 44)
check('m1', 'phone: no horizontal scroll, touch targets >= 44px', noHScroll && small.length === 0,
  `hscroll: ${noHScroll ? 'none' : 'PRESENT'}; undersized targets: ` +
    (small.length ? small.map((s) => `${s.k}=${s.h}px`).join(', ') : 'none'))

await m.screenshot({ path: 'shot-mobile.png' })

check('js', 'no console errors or unhandled exceptions', consoleErrors.length === 0,
  consoleErrors.slice(0, 4).join('\n') || 'clean')

check('sk', 'first card painted without a visible skeleton stall', !hadSkeleton,
  hadSkeleton ? 'a skeleton was observed while walking the deck' : 'shards arrived ahead of the card')

await browser.close()

console.log()
if (fails.length) {
  console.log(`  ${fails.length} FAILED: ${fails.join(', ')}\n`)
  process.exit(1)
}
console.log('  all interface criteria pass\n')
