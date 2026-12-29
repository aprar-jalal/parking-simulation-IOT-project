import { useCallback, useEffect, useRef, useState } from 'react'
import { apiCall } from '../auth/AuthContext'

const EMPTY = { path: null, data: null, error: null }

/**
 * GET a Node-RED API and keep the JSON in state.
 * Re-fetches when `path` changes and every `refreshMs` milliseconds.
 * data and error always belong to the current `path`: while a new path is loading, data is null.
 */
export default function useApi(path, refreshMs = 60000) {
  const [state, setState] = useState(EMPTY)
  const calls = useRef({ last: 0 }) // only the newest request may change the state

  const load = useCallback(async () => {
    const call = ++calls.current.last
    let data = null
    let error = null
    try { data = await apiCall(path) } catch (e) { error = e.message }
    if (call !== calls.current.last) return // a slow, old reply
    // a failed refresh keeps the last good data of the same path
    setState((s) => ({ path, error, data: error && s.path === path ? s.data : data }))
  }, [path])

  useEffect(() => {
    const c = calls.current
    load()
    const t = setInterval(load, refreshMs)
    return () => { clearInterval(t); c.last++ } // forget requests still on their way
  }, [load, refreshMs])

  const current = state.path === path
  return { data: current ? state.data : null, error: current ? state.error : null, loading: !current, reload: load }
}
