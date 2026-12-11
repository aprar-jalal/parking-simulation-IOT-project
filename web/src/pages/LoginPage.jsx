import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'

export default function LoginPage() {
  const { login, register } = useAuth()
  const [mode, setMode] = useState('login') // login | register
  const [form, setForm] = useState({ university_id: '', full_name: '', password: '' })
  const [msg, setMsg] = useState(null) // { kind: 'err' | 'ok', text }
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      if (mode === 'login') {
        await login(form.university_id, form.password)
      } else {
        const r = await register(form)
        setMode('login')
        setForm({ ...form, password: '' })
        setMsg(r.status === 'approved'
          ? { kind: 'ok', text: 'You are the first user, so your account is the admin. Sign in now.' }
          : { kind: 'ok', text: 'Account created. An admin must approve it before you can sign in.' })
      }
    } catch (err) {
      setMsg({ kind: 'err', text: err.message === 'Failed to fetch' ? 'Cannot reach Node-RED' : err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand big-brand"><span className="logo">P</span> Smart Parking</div>
        <p className="mu">An-Najah National University · Parking lot A</p>

        <div className="seg full" role="tablist">
          <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setMsg(null) }}>Sign in</button>
          <button type="button" className={mode === 'register' ? 'on' : ''} onClick={() => { setMode('register'); setMsg(null) }}>Create account</button>
        </div>

        <label>University ID
          <input value={form.university_id} onChange={set('university_id')} autoComplete="username" required maxLength={20} />
        </label>
        {mode === 'register' && (
          <label>Full name
            <input value={form.full_name} onChange={set('full_name')} autoComplete="name" required maxLength={100} />
          </label>
        )}
        <label>Password
          <input type="password" value={form.password} onChange={set('password')} required minLength={mode === 'register' ? 8 : 1}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        </label>

        {msg && <p className={msg.kind === 'err' ? 'err' : 'okmsg'}>{msg.text}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        {mode === 'register' && <p className="mu small">You get a mock parking card and car plate. The admin can link your real card.</p>}
      </form>
    </div>
  )
}
