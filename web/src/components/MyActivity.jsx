import { useEffect } from 'react'
import useApi from '../hooks/useApi'

// "Today 19:55", "Yesterday 08:12", "Mon 8 Dec 08:12"
function when(iso) {
  const d = new Date(iso)
  const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day0(new Date()) - day0(d)) / 86400000)
  if (diff === 0) return `Today ${t}`
  if (diff === 1) return `Yesterday ${t}`
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ` ${t}`
}

const stay = (ms) => {
  const m = Math.max(1, Math.round(ms / 60000))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

// one database row -> text + colour
function describe(row, rows, i) {
  const [kind, spot] = row.result.split(' ')
  if (kind === 'opened') return { text: 'Entered through the gate', cls: 'ok' }
  if (kind === 'denied_card') return { text: 'Card refused at the gate', cls: 'no' }
  if (kind === 'denied_full') return { text: 'Lot full, could not enter', cls: 'no' }
  if (kind === 'denied_inside') return { text: 'Refused: your car is already inside', cls: 'no' }
  if (kind === 'parked') return { text: `Parked in ${spot}`, cls: '' }
  if (kind === 'left') {
    // the matching "parked" row is the next older one for the same spot
    const p = rows.slice(i + 1).find((r) => r.result === `parked ${spot}`)
    return { text: `Left ${spot}${p ? ` · stayed ${stay(new Date(row.ts) - new Date(p.ts))}` : ''}`, cls: 'wait' }
  }
  return { text: row.result, cls: '' }
}

/** Only the signed-in user's own events, from the database (survives a page refresh). */
export default function MyActivity({ refreshKey }) {
  const { data, error, reload } = useApi('/api/web/myactivity', 30000)

  // something happened to my car -> read again (a moment later, after Node-RED saved it)
  useEffect(() => {
    if (!refreshKey) return
    const t = setTimeout(reload, 1200)
    return () => clearTimeout(t)
  }, [refreshKey, reload])

  const rows = data || []
  return (
    <>
      <h2>My activity</h2>
      {error && <p className="err small">{error}</p>}
      <ul className="log">
        {!rows.length && !error && <li className="mu">No visits yet. Drive to the gate to start.</li>}
        {rows.slice(0, 8).map((r, i) => {
          const d = describe(r, rows, i)
          return (
            <li key={r.ts + r.result} className={d.cls}>
              <time>{when(r.ts)}</time> <span>{d.text}</span>
            </li>
          )
        })}
      </ul>
    </>
  )
}
