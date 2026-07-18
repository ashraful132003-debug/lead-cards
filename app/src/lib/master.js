/**
 * The master deck — one growing, de-duplicated list that every dropped file
 * appends into. It is the single source of truth for de-duplication: a lead is
 * the same lead when its name, phone and address all match, and a duplicate is
 * dropped on sight without touching the row already there (its owner and log
 * status are left exactly as they were).
 *
 * It persists in IndexedDB (localStorage is too small for a "mega" sheet), and
 * can be mirrored to a Google Sheet — see lib/sheet.js.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

// The three people who work the deck. Exactly one owns a lead at a time.
export const OWNERS = [
  { key: 'sahid', label: 'Sahid' },
  { key: 'anas', label: 'Anas' },
  { key: 'ashraful', label: 'Ashraful' },
]
const OWNER_KEYS = new Set(OWNERS.map((o) => o.key))
export const ownerLabel = (key) => OWNERS.find((o) => o.key === key)?.label || ''

// --------------------------------------------------------------- dedup key

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** name + phone + address, merged — the identity of a lead. */
export function dedupeKey(lead) {
  return [norm(lead.businessName), lead.phoneE164 || '', norm(lead.address)].join('|')
}

/** A stable id derived from the dedup key, so the same lead always maps to the
 *  same row here and in the Google Sheet. */
export function leadId(lead) {
  const s = dedupeKey(lead)
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return 'm' + (h >>> 0).toString(16).padStart(8, '0')
}

/** Turn a parsed lead into a master row: stable id, a part label, empty log. */
function toMaster(lead, part) {
  return {
    ...lead,
    id: leadId(lead),
    part: part || '',
    owner: '',
    status: '',
  }
}

/**
 * Append parsed leads into the master, dropping any whose key already exists
 * (in the master or earlier in the same batch). Never mutates existing rows.
 */
export function appendDeduped(existing, incoming, part) {
  const seen = new Set(existing.map(dedupeKey))
  const added = []
  for (const lead of incoming) {
    const key = dedupeKey(lead)
    if (seen.has(key)) continue
    seen.add(key)
    added.push(toMaster(lead, part))
  }
  return { added, dropped: incoming.length - added.length }
}

// --------------------------------------------------------------- overview

export function overview(leads) {
  const byStatus = {}
  const byOwner = { unassigned: 0 }
  const byPart = {}
  let logged = 0
  let withWhatsapp = 0
  for (const o of OWNERS) byOwner[o.key] = 0

  for (const l of leads) {
    if (l.status) {
      logged += 1
      byStatus[l.status] = (byStatus[l.status] || 0) + 1
    }
    if (l.owner && OWNER_KEYS.has(l.owner)) byOwner[l.owner] += 1
    else byOwner.unassigned += 1
    const part = l.part || '(no part)'
    byPart[part] = (byPart[part] || 0) + 1
    if (l.whatsappOk) withWhatsapp += 1
  }
  return { total: leads.length, logged, withWhatsapp, byStatus, byOwner, byPart }
}

/** The parts present, sorted, for the filter. */
export function partsOf(leads) {
  return [...new Set(leads.map((l) => l.part || '(no part)'))].sort((a, b) =>
    a.localeCompare(b),
  )
}

// -------------------------------------------------------------- IndexedDB

const DB = 'leadmaster'
const STORE = 'leads'
// Fallback when IndexedDB is unavailable (private mode / old engine). Keeps the
// app working for the session even if nothing persists.
const memory = new Map()
const hasIdb = () => typeof indexedDB !== 'undefined'

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Run a transaction, resolving once it commits. */
async function withStore(mode, fn) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    fn(t.objectStore(STORE))
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

export async function loadAll() {
  if (!hasIdb()) return [...memory.values()]
  try {
    const db = await openDb()
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll()
      req.onsuccess = () => resolve(req.result || [])
      req.onerror = () => reject(req.error)
    })
  } catch {
    return [...memory.values()]
  }
}

export async function putMany(leads) {
  if (!leads.length) return
  if (!hasIdb()) {
    leads.forEach((l) => memory.set(l.id, l))
    return
  }
  await withStore('readwrite', (store) => leads.forEach((l) => store.put(l)))
}

export async function putOne(lead) {
  if (!hasIdb()) {
    memory.set(lead.id, lead)
    return
  }
  await withStore('readwrite', (store) => store.put(lead))
}

export async function clearStore() {
  memory.clear()
  if (hasIdb()) await withStore('readwrite', (store) => store.clear())
}

// --------------------------------------------------------------- the hook

/**
 * The master deck as React state, backed by IndexedDB. Every mutation writes
 * through to storage so a reload shows the same deck.
 */
export function useMaster() {
  const [leads, setLeads] = useState([])
  const [ready, setReady] = useState(false)
  const ref = useRef([]) // current leads, for de-dup without stale closures
  ref.current = leads

  useEffect(() => {
    let alive = true
    loadAll().then((ls) => {
      if (!alive) return
      setLeads(ls)
      setReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  const addLeads = useCallback(async (incoming, part) => {
    const { added, dropped } = appendDeduped(ref.current, incoming, part)
    if (added.length) {
      await putMany(added)
      setLeads((prev) => [...prev, ...added])
    }
    return { added: added.length, dropped }
  }, [])

  const patch = useCallback(async (id, fields) => {
    let next
    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l
        next = { ...l, ...fields }
        return next
      }),
    )
    if (next) await putOne(next)
    return next
  }, [])

  const setStatus = useCallback((id, status) => patch(id, { status }), [patch])
  const setOwner = useCallback((id, owner) => patch(id, { owner }), [patch])

  /** Replace the whole master (used by import / pulling the sheet). */
  const replaceAll = useCallback(async (rows) => {
    await clearStore()
    await putMany(rows)
    setLeads(rows)
  }, [])

  const reset = useCallback(async () => {
    await clearStore()
    setLeads([])
  }, [])

  return { leads, ready, addLeads, setStatus, setOwner, replaceAll, reset }
}
