import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { API_BASE } from '../config'

const OFFLINE = 'Cannot reach Node-RED. Is it running?'

/**
 * Small helper for the Node-RED API.
 * The session lives in an httpOnly cookie ("sid"), so the browser sends it by itself:
 * our JavaScript never sees or stores the session id.
 */
export async function apiCall(path, body) {
  let res
  try {
    res = await fetch(API_BASE + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'include',
    })
  } catch {
    throw new Error(OFFLINE) // the website itself is not reachable
  }
  const isJson = (res.headers.get('content-type') || '').includes('json')
  const data = isJson ? await res.json() : {}
  if (res.status === 401 && !path.includes('/auth/')) window.dispatchEvent(new Event('auth:expired'))
  if (!isJson) {
    // Node-RED always answers JSON. 5xx without JSON = Vite could not reach Node-RED; anything else = the flow is missing
    throw new Error(res.status >= 500 ? OFFLINE : `No API at ${path.split('?')[0]} (import node-red-website-api.json and Deploy)`)
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  // undefined = still checking, null = signed out, object = signed in
  const [user, setUser] = useState(undefined)

  // already signed in from an earlier visit?
  useEffect(() => {
    apiCall('/api/web/auth/me').then((d) => setUser(d.user)).catch(() => setUser(null))
  }, [])

  // any API call that answers 401 (session expired, Node-RED restarted) signs us out
  useEffect(() => {
    const out = () => setUser(null)
    window.addEventListener('auth:expired', out)
    return () => window.removeEventListener('auth:expired', out)
  }, [])

  const login = useCallback(async (university_id, password) => {
    const d = await apiCall('/api/web/auth/login', { university_id, password })
    setUser(d.user)
  }, [])
  const register = useCallback((form) => apiCall('/api/web/auth/register', form), [])
  const logout = useCallback(async () => {
    try { await apiCall('/api/web/auth/logout', {}) } catch { /* signed out anyway */ }
    setUser(null)
  }, [])

  return <AuthContext.Provider value={{ user, login, register, logout }}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext)
