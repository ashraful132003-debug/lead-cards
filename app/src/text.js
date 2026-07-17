// Arabic, Hebrew, Syriac, Thaana, and the Arabic presentation forms.
const RTL = /[֑-߿ࡠ-ࣿיִ-﷽ﹰ-ﻼ]/

/**
 * Direction for a single field, not the page.
 *
 * PRD §7.4: a business name in Arabic must set its own element to rtl, while
 * the chrome stays ltr — the arrows mean "previous and next in the deck", and
 * that meaning does not flip with the language of one lead.
 */
export const dirOf = (s) => (RTL.test(s || '') ? 'rtl' : 'ltr')

/** 7648 -> '7,648' or '7.648', per the viewer's locale. */
export const formatCount = (n) =>
  typeof n === 'number' ? n.toLocaleString() : ''

/** 4.5 -> '4.5'. One decimal, always, so the star row doesn't jitter. */
export const formatRating = (n) => (typeof n === 'number' ? n.toFixed(1) : '')
