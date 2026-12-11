import { useEffect, useState } from 'react'
import useApi from '../hooks/useApi'

const two = (n) => String(n).padStart(2, '0')
const hh = (h) => `${two(h)}:00`
const FIRST = 6
const LAST = 21

/**
 * Small traffic analysis on the Live page.
 * Uses how full the lot usually is at each hour (last 30 days)
 * and the hour the visitor is looking at the site right now.
 */
function suggest(rows, nowHour) {
  const byHour = Object.fromEntries((rows || []).filter((r) => r.samples > 0).map((r) => [r.hour, r.pct]))
  if (!Object.keys(byHour).length) return { text: 'Not enough history yet. Suggestions appear after a few days of use.', kind: '' }

  const now = byHour[nowHour]
  // the next 5 hours (today only) that have history
  const next = []
  for (let h = nowHour + 1; h <= Math.min(LAST, nowHour + 5); h++) if (byHour[h] != null) next.push({ h, pct: byHour[h] })
  const best = next.reduce((a, x) => (!a || x.pct < a.pct ? x : a), null)

  if (nowHour < FIRST || nowHour > LAST) {
    const morning = Object.entries(byHour).filter(([h]) => h >= 7 && h <= 10).sort((a, b) => a[1] - b[1])[0]
    return morning
      ? { text: `The lot is closed for the night. Tomorrow, ${hh(+morning[0])} is usually the easiest (${morning[1]}% full).`, kind: '', hour: +morning[0] }
      : { text: 'The lot is quiet at night.', kind: '' }
  }
  if (now != null && now <= 50) return { text: `Good time to come now: usually only ${now}% full at ${hh(nowHour)}.`, kind: 'ok', hour: nowHour }
  if (best && (now == null || best.pct <= now - 10)) {
    return { text: `Busy now${now != null ? ` (usually ${now}% full)` : ''}. Come at ${hh(best.h)}: usually only ${best.pct}% full.`, kind: 'wait', hour: best.h }
  }
  return { text: `Busy for the next hours${now != null ? `, around ${now}% full` : ''}. Expect to wait for a spot.`, kind: 'no', hour: null }
}

export default function BestTime() {
  const { data, error } = useApi('/api/web/busyness?days=30', 5 * 60000)
  const [nowHour, setNowHour] = useState(() => new Date().getHours())
  useEffect(() => {
    const t = setInterval(() => setNowHour(new Date().getHours()), 60000)
    return () => clearInterval(t)
  }, [])

  if (error) return <p className="err small">{error}</p>
  const rows = (data || []).filter((r) => r.hour >= FIRST && r.hour <= LAST)
  const tip = suggest(data, nowHour)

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
