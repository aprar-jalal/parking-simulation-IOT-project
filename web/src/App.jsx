import { lazy, Suspense } from 'react'
import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import LoginPage from './pages/LoginPage'

// each page is loaded only when you open it (three.js and the charts are big)
const LivePage = lazy(() => import('./pages/LivePage'))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'))
const UsersPage = lazy(() => import('./pages/UsersPage'))

export default function App() {
  const { user, logout } = useAuth()

  if (user === undefined) return <p className="mu" style={{ padding: 20 }}>Loading…</p>
  if (user === null) return <LoginPage />          // not signed in -> only the login page exists

  const admin = user.role === 'admin'
  return (
    <div className="app">
      <nav className="nav">
        <span className="brand">
          <span className="logo">P</span>
          Smart Parking <small>An-Najah</small>
        </span>
        <div className="links">
          <NavLink to="/" end>Live</NavLink>
          {admin && <NavLink to="/analytics">Analytics</NavLink>}
          {admin && <NavLink to="/users">Users</NavLink>}
        </div>
        <div className="who">
          <span className="mu">{user.name}{admin ? ' · admin' : ''}</span>
          <button onClick={logout}>Sign out</button>
        </div>
      </nav>
      <main>
        <Suspense fallback={<p className="mu" style={{ padding: 20 }}>Loading…</p>}>
          <Routes>
            <Route path="/" element={<LivePage />} />
            {admin && <Route path="/analytics" element={<AnalyticsPage />} />}
            {admin && <Route path="/users" element={<UsersPage />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  )
}
