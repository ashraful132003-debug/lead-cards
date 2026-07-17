/**
 * The call log — which leads you have messaged, called, heard back from, or set
 * aside. It is the one piece of state the app remembers between sessions, so it
 * lives in localStorage rather than in a file (the app has no backend).
 *
 * Keyed by deck and by the lead's stable id, so re-dropping the same sheet shows
 * the same log, and two different lists never bleed into each other.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'

// The outreach states, in the order the log menu offers them. Tones map to
// badge colours in styles.css — none of them the WhatsApp green, which marks
// the action and nothing else.
export const LOG_STATUSES = [
  { key: 'messaged', label: 'Messaged', tone: 'sent' },
  { key: 'called', label: 'Called', tone: 'called' },
  { key: 'replied', label: 'Replied', tone: 'replied' },
  { key: 'ignored', label: 'Ignored', tone: 'ignored' },
]

const BY_KEY = Object.fromEntries(LOG_STATUSES.map((s) => [s.key, s]))
export const statusMeta = (key) => BY_KEY[key] || null

const STORE = 'leadlog:v1'

function readAll() {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}')
  } catch {
    return {}
  }
}

function writeAll(all) {
  try {
    localStorage.setItem(STORE, JSON.stringify(all))
  } catch {
    /* private mode / quota: the log stays in memory for this session */
  }
}

/**
 * Read and write the log for one deck.
 *   statusOf(id)         -> status key or ''
 *   setStatus(id, key)   -> key '' clears it
 *   counts               -> { total logged, messaged, called, replied, ignored }
 */
export function useLog(deckKey) {
  const [map, setMap] = useState(() => (deckKey ? readAll()[deckKey] || {} : {}))

  // Switching decks loads that deck's own log.
  useEffect(() => {
    setMap(deckKey ? readAll()[deckKey] || {} : {})
  }, [deckKey])

  const setStatus = useCallback(
    (id, status) => {
      setMap((prev) => {
        const next = { ...prev }
        if (status) next[id] = status
        else delete next[id]
        if (deckKey) {
          const all = readAll()
          all[deckKey] = next
          writeAll(all)
        }
        return next
      })
    },
    [deckKey],
  )

  const statusOf = useCallback((id) => map[id] || '', [map])

  const counts = useMemo(() => {
    const c = { logged: 0 }
    for (const s of LOG_STATUSES) c[s.key] = 0
    for (const v of Object.values(map)) {
      if (BY_KEY[v]) {
        c.logged += 1
        c[v] += 1
      }
    }
    return c
  }, [map])

  return { statusOf, setStatus, counts }
}
