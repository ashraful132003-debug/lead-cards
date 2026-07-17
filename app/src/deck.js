import { useCallback, useEffect, useReducer, useRef, useState } from 'react'

// Shards are fetched relative to the document, so the deck follows the app
// wherever it is deployed — domain root, subpath, or file server.
const BASE = new URL('leads/', document.baseURI).href

const shardName = (n) => `${String(n).padStart(4, '0')}.json`

/**
 * The deck, loaded a shard at a time.
 *
 * Nothing here scales with the size of the scrape: we hold the shards actually
 * visited, fetch on demand, and prefetch only the immediate neighbours. A deck
 * of 100 and a deck of 100,000 cost the same to open and the same to page
 * through — which is the whole point of sharding the data in build.py.
 */
export function useDeck() {
  const [meta, setMeta] = useState(null)
  const [error, setError] = useState('')
  // Whether the meta fetch has finished either way. Without this the app would
  // decide "no deck, show the drop zone" while the fetch was still in flight,
  // and a real deck would flash the upload screen before appearing.
  const [settled, setSettled] = useState(false)
  const [, bump] = useReducer((x) => x + 1, 0)
  const shards = useRef(new Map()) // shard index -> array | 'loading' | 'error'

  useEffect(() => {
    let alive = true
    fetch(`${BASE}meta.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`meta.json ${r.status}`)
        return r.json()
      })
      .then((m) => {
        if (!alive) return
        setMeta(m)
        setSettled(true)
      })
      // No prebuilt deck is a normal state, not a failure: the app's front door
      // is the drop zone. Only record it so callers can tell "none" from "not yet".
      .catch(() => {
        if (!alive) return
        setError('none')
        setSettled(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const ensure = useCallback(
    (index) => {
      if (!meta) return
      if (index < 0 || index >= meta.total) return
      const n = Math.floor(index / meta.shardSize)
      if (shards.current.has(n)) return

      shards.current.set(n, 'loading')
      fetch(`${BASE}${shardName(n)}`)
        .then((r) => {
          if (!r.ok) throw new Error(`${shardName(n)} ${r.status}`)
          return r.json()
        })
        .then((rows) => {
          shards.current.set(n, rows)
          bump()
        })
        .catch(() => {
          shards.current.set(n, 'error')
          bump()
        })
    },
    [meta],
  )

  /** The lead at an index, or undefined while its shard is still in flight. */
  const leadAt = useCallback(
    (index) => {
      if (!meta || index < 0 || index >= meta.total) return undefined
      const rows = shards.current.get(Math.floor(index / meta.shardSize))
      if (!Array.isArray(rows)) return undefined
      return rows[index % meta.shardSize]
    },
    [meta],
  )

  return { meta, error, settled, ensure, leadAt, total: meta?.total ?? 0 }
}
