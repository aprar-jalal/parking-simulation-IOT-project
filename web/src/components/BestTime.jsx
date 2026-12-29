import { useEffect, useState } from 'react'
import useApi from '../hooks/useApi'

const two = (n) => String(n).padStart(2, '0')
const hh = (h) => `${two(h)}:00`
const FIRST = 6
const LAST = 21

/**
 * Small traffic analysis on the Live page.
 * First the spots that are free right now (free = null when the sensors are offline),
 * then how full the lot usually is at each hour (last 30 days).
 */
function suggest(rows, nowHour, free, total) {
  const byHour = Object.fromEntries((rows || []).filter((r) => r.samples > 0).map((r) => [r.hour, r.pct]))

  if (nowHour < FIRST || nowHour > LAST) {
    const morning = Object.entries(byHour).filter(([h]) => h >= 7 && h <= 10).sort((a, b) => a[1] - b[1])[0]
    const day = nowHour < FIRST ? 'This morning' : 'Tomorrow' // after midnight the next morning is today
    return morning
      ? { text: `The lot is closed for the night. ${day}, ${hh(+morning[0])} is usually the easiest (${morning[1]}% full).`, kind: '', hour: +morning[0] }
      : { text: 'The lot is quiet at night.', kind: '' }
  }

  const now = byHour[nowHour]
  // the next 5 hours (today only) that have history
  const next = []
  for (let h = nowHour + 1; h <= Math.min(LAST, nowHour + 5); h++) if (byHour[h] != null) next.push({ h, pct: byHour[h] })
  const best = next.reduce((a, x) => (!a || x.pct < a.pct ? x : a), null)

  // what the sensors see now is worth more than the average
  if (free > 0) {
    const hurry = now > 50 ? ` It is usually ${now}% full at this hour, so don't wait too long.` : ''
    return { text: `Good time to come now: ${free} of ${total} spots free.${hurry}`, kind: 'ok', hour: nowHour }
  }
  if (free === 0) {
    return best && best.pct < 85
      ? { text: `Full right now. ${hh(best.h)} is usually easier (${best.pct}% full).`, kind: 'wait', hour: best.h }
      : { text: 'Full right now. Expect to wait for a spot.', kind: 'no' }
  }

  // sensors offline: only the history is left
  if (now == null) return { text: 'Not enough history yet. Suggestions appear after a few days of use.', kind: '' }
  if (now <= 50) return { text: `Usually a good time to come: only ${now}% full at ${hh(nowHour)}.`, kind: 'ok', hour: nowHour }
  if (best && best.pct <= now - 10) {
    return { text: `Usually busy now (${now}% full). Come at ${hh(best.h)}: usually only ${best.pct}% full.`, kind: 'wait', hour: best.h }
  }
  return { text: `Usually busy for the next hours, around ${now}% full. Expect to wait for a spot.`, kind: 'no' }
}

export default function BestTime({ free, total }) {
  const { data, error, loading } = useApi('/api/web/busyness?days=30', 5 * 60000)
  const [nowHour, setNowHour] = useState(() => new Date().getHours())
  useEffect(() => {
    const t = setInterval(() => setNowHour(new Date().getHours()), 60000)
    return () => clearInterval(t)
  }, [])

  if (error) return <p className="err small">{error}</p>
  const rows = (data || []).filter((r) => r.hour >= FIRST && r.hour <= LAST)
  const tip = loading ? { text: 'Loading…', kind: '' } : suggest(data, nowHour, free, total)

  return (
    <div className="besttime">
      <div className={'card ' + tip.kind}>
        <b>Best time to come</b>
        <span>{tip.text}</span>
      </div>
      <div className="minibars" aria-label="How full the lot usually is, per hour">
        {rows.map((r) => (
          <div key={r.hour} className={'mb' + (r.hour === nowHour ? ' now' : '') + (r.hour === tip.hour ? ' pick' : '')}
            title={`${hh(r.hour)}: ${r.samples ? r.pct + '% full' : 'no data'}`}>
            <i style={{ height: `${r.samples ? Math.max(4, r.pct) : 4}%`, opacity: r.samples ? 1 : 0.3 }} />
          </div>
        ))}
      </div>
      <div className="mbaxis"><span>{hh(FIRST)}</span><span>12:00</span><span>{hh(LAST)}</span></div>
    </div>
  )
}
