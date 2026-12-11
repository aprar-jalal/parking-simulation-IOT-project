import { useCallback, useEffect, useState } from 'react'
import { apiCall } from '../auth/AuthContext'

/**
 * GET a Node-RED API and keep the JSON in state.
 * Re-fetches when `path` changes and every `refreshMs` milliseconds.
 */
export default function useApi(path, refreshMs = 60000) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      setData(await apiCall(path))
      setError(null)
    } catch (e) {
      setError(e.message === 'Failed to fetch' ? 'Cannot reach Node-RED' : e.message)
    } finally {
      setLoading(false)
    }
  }, [path])

  useEffect(() => {
    load()
    const t = setInterval(load, refreshMs)
    return () => clearInterval(t)
  }, [load, refreshMs])

  return { data, error, loading, reload: load }
}
