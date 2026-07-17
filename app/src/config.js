import { useEffect, useState } from 'react'

// Generated from config.yaml by pipeline/emit_config.py, so the browser cleaner
// and the Python cleaner obey one set of rules rather than two that drift.
const URL_ = new URL('config.json', document.baseURI).href

export function useConfig() {
  const [config, setConfig] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    fetch(URL_)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then((c) => alive && setConfig(c))
      .catch(
        () =>
          alive &&
          setError('Could not load config.json. Run: python pipeline/emit_config.py'),
      )
    return () => {
      alive = false
    }
  }, [])

  return { config, error }
}
