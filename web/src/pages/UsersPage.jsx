import { useState } from 'react'
import useApi from '../hooks/useApi'
import { apiCall } from '../auth/AuthContext'
import { cardCode, codeColor } from '../cardColor'

const date = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '–')

// Admin only: approve new accounts and (optionally) link a real card to a user
export default function UsersPage() {
  const users = useApi('/api/web/admin/users', 30000)
  const [cards, setCards] = useState({}) // card field being edited, per user id
  const [msg, setMsg] = useState(null)

  async function save(u, status) {
    setMsg(null)
    try {
      const card = cards[u.id] ?? u.rfid_uid ?? ''
      await apiCall('/api/web/admin/user', { id: u.id, status, rfid_uid: card })
      setMsg({ kind: 'ok', text: `${u.full_name}: ${status}` })
      users.reload()
    } catch (e) {
      setMsg({ kind: 'err', text: e.message })
    }
  }

  const pending = (users.data || []).filter((u) => u.status === 'pending').length

  return (
    <div className="analytics">
      <div className="ahead">
        <div>
          <h1>Users</h1>
          <p className="mu">{pending ? `${pending} account(s) waiting for approval.` : 'No accounts waiting.'}</p>
        </div>
      </div>
      {users.error && <p className="err banner">{users.error}</p>}
      {msg && <p className={msg.kind === 'err' ? 'err banner' : 'okmsg banner'}>{msg.text}</p>}

      <section className="apanel">
        <div className="tablewrap">
          <table>
            <thead>
              <tr><th>University ID</th><th>Name</th><th>Role</th><th>Status</th><th>Car plate</th><th>Card UID</th><th>Joined</th><th /></tr>
            </thead>
            <tbody>
              {(users.data || []).map((u) => (
                <tr key={u.id}>
                  <td className="mono">{u.university_id}</td>
                  <td>{u.full_name}</td>
                  <td>{u.role}</td>
                  <td><span className={'tag ' + (u.status === 'approved' ? 'ok' : u.status === 'rejected' ? 'no' : 'wait')}>{u.status}</span></td>
                  <td className="mono">{u.car_plate || '–'}</td>
                  <td>
                    {u.rfid_uid && <i className="swatch" style={{ background: codeColor(cardCode(u.rfid_uid)) }} title="Colour of this card's car in the 3D lot" />}
                    {u.role === 'admin' ? <span className="mu">–</span> : (
                      <input className="cardin mono" value={cards[u.id] ?? u.rfid_uid ?? ''} placeholder="01:02:03:04"
                        onChange={(e) => setCards({ ...cards, [u.id]: e.target.value })} aria-label={`Card UID of ${u.full_name}`} />
                    )}
                  </td>
                  <td>{date(u.created_at)}</td>
                  <td className="actions">
                    {u.role !== 'admin' && (
                      <div>
                        <button className="ok" onClick={() => save(u, 'approved')}>{u.status === 'approved' ? 'Save' : 'Approve'}</button>
                        {u.status !== 'rejected' && <button className="no" onClick={() => save(u, 'rejected')}>Reject</button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="mu small">
        Every new account gets a mock card. To use a Wokwi card at the real reader, type its UID (Blue = 01:02:03:04) and press Save.
      </p>
    </div>
  )
}
