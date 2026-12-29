import { useState } from 'react'
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell, ReferenceLine, ComposedChart, Line, Legend,
} from 'recharts'
import useApi from '../hooks/useApi'

// Business view for admins: only totals, averages and percentages,
// never who parked or which card was used.

const PERIODS = [
  { days: 0, label: 'Today' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
]
const FULL = 85 // % at which we call the lot "near capacity"
const two = (n) => String(n).padStart(2, '0')
const hh = (h) => `${two(h)}:00`
const span = (h) => `${two(h)}:00–${two((h + 1) % 24)}:00`
const levelColor = (pct) => (pct >= FULL ? '#ff5a4d' : pct >= 60 ? '#f2b84b' : '#37d67a')
const weekday = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })
const stayText = (m) => (m == null ? '–' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`)

const tip = {
  contentStyle: { background: '#101822', border: '1px solid #2a3948', borderRadius: 8, color: '#e6edf5' },
  labelStyle: { color: '#8fa3b8' },
  cursor: { fill: 'rgba(76,195,255,.08)' },
}

// turn the numbers into plain-language findings + what to do about them
function buildInsights(s, hours, spots) {
  if (!s) return []
  const out = []
  const known = hours.filter((h) => h.samples > 0)
  const peak = known.reduce((a, h) => (!a || h.pct > a.pct ? h : a), null)

  const busy = known.filter((h) => h.pct >= FULL)
  if (busy.length) {
    // hours next to each other become one window: 8, 9, 16 -> 08:00–10:00 and 16:00–17:00
    const windows = []
    for (const { hour } of busy) {
      const last = windows[windows.length - 1]
      if (last && last.end === hour) last.end = hour + 1
      else windows.push({ start: hour, end: hour + 1 })
    }
    out.push({ tone: 'bad', title: `Near capacity ${windows.map((w) => `${hh(w.start)}–${hh(w.end)}`).join(' and ')}`,
      text: `The lot is on average ${Math.max(...busy.map((h) => h.pct))}% full at the busiest of these hours. Drivers arriving then risk finding no space: consider reserved staff spots or more capacity.` })
  } else if (peak) {
    out.push({ tone: 'ok', title: 'Capacity is enough',
      text: `Even at the busiest hour (${span(peak.hour)}) the lot is only ${peak.pct}% full on average.` })
  }
  if (s.lost_demand_pct >= 5) {
    out.push({ tone: 'bad', title: `${s.lost_demand_pct}% of valid entries refused (lot full)`,
      text: `${s.turned_away} drivers with an approved card could not enter. Demand is higher than the ${s.spots} spots at peak times.` })
  }
  if (s.occupancy_pct < 30) {
    out.push({ tone: 'warn', title: `Low average use (${s.occupancy_pct}%)`,
      text: 'Outside the peak most spots stand empty. The lot could be shared with visitors or another faculty in quiet hours.' })
  }
  const work = known.filter((h) => h.hour >= 7 && h.hour <= 18)
  const quiet = work.reduce((a, h) => (!a || h.pct < a.pct ? h : a), null)
  if (quiet) {
    out.push({ tone: 'info', title: `Quietest working hour: ${span(quiet.hour)}`,
      text: `Only ${quiet.pct}% full. Best time for cleaning, maintenance or visitor appointments.` })
  }
  if (spots.length > 1) {
    const hi = spots.reduce((a, r) => (r.pct > a.pct ? r : a))
    const lo = spots.reduce((a, r) => (r.pct < a.pct ? r : a))
    if (hi.pct - lo.pct >= 15) {
      out.push({ tone: 'warn', title: `${lo.spot} is used less than ${hi.spot}`,
        text: `${lo.pct}% vs ${hi.pct}% of the time. Check the signage, size or access of ${lo.spot}.` })
    }
  }
  if (s.unknown_cards > 0) {
    out.push({ tone: 'info', title: `${s.unknown_cards} taps by unregistered cards`,
      text: 'People without access tried to enter. A visitor registration process could turn them into users.' })
  }
  if (s.uptime_pct < 99 || s.open_failures > 0) {
    out.push({ tone: 'bad', title: `Sensors online ${s.uptime_pct}% of the time`,
      text: `${s.open_failures} failure(s) still open. Readings are missing while the ESP32 is offline: check its power and Wi-Fi.` })
  } else {
    out.push({ tone: 'ok', title: `Sensors online ${s.uptime_pct}% of the time`, text: 'Good data quality for decisions.' })
  }
  return out
}

function Panel({ title, sub, className = '', state, children }) {
  return (
    <section className={'apanel ' + className}>
      <header>
        <h2>{title}</h2>
        {sub && <span className="mu">{sub}</span>}
      </header>
      {state?.error ? <p className="err">{state.error}</p> : state?.loading && !state.data ? <p className="mu">Loading…</p> : children}
    </section>
  )
}

function Kpi({ label, value, hint, tone }) {
  return (
    <div className={'kpi ' + (tone || '')}>
      <span className="lbl">{label}</span>
      <span className="num">{value}</span>
      <span className="hint">{hint}</span>
    </div>
  )
}

export default function AnalyticsPage() {
  const [days, setDays] = useState(7)
  const q = `?days=${days}`
  const summary = useApi('/api/web/summary' + q)
  const busyness = useApi('/api/web/busyness' + q)
  const daily = useApi('/api/web/daily' + q)
  const spots = useApi('/api/web/spots' + q)

  const s = summary.data?.[0]
  const hours = (busyness.data || []).filter((h) => h.hour >= 6 && h.hour <= 21)
  const known = hours.filter((h) => h.samples > 0)
  const peak = known.reduce((a, h) => (!a || h.pct > a.pct ? h : a), null)
  const spotRows = spots.data || []
  // the findings combine three APIs: wait until all of them belong to the chosen period
  const waiting = summary.loading || busyness.loading || spots.loading
  const insights = waiting ? [] : buildInsights(s, hours, spotRows)
  const total = s ? s.entered + s.turned_away + s.unknown_cards : 0
  const share = (n) => (total ? Math.round((100 * n) / total) : 0)

  return (
    <div className="analytics">
      <div className="ahead">
        <div>
          <h1>Parking performance</h1>
          <p className="mu">Totals and averages only, no personal data. Use them to plan capacity, staff and maintenance.</p>
        </div>
        <div className="seg" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.days} className={p.days === days ? 'on' : ''} onClick={() => setDays(p.days)}>{p.label}</button>
          ))}
        </div>
      </div>

      {summary.error && <p className="err banner">{summary.error}</p>}

      <div className="kpis">
        <Kpi label="Average occupancy" value={s ? `${s.occupancy_pct}%` : '–'} hint={`of ${s?.spots ?? '–'} spots in use`}
          tone={s?.occupancy_pct >= FULL ? 'bad' : ''} />
        <Kpi label="Peak demand" value={peak ? span(peak.hour) : '–'} hint={peak ? `${peak.pct}% full on average` : busyness.loading ? '–' : 'not enough data'} tone="accent" />
        <Kpi label="Turnover" value={s ? s.turnover : '–'} hint="cars per spot per day" />
        <Kpi label="Average stay" value={stayText(s?.avg_stay_min)} hint="per parked car" />
        <Kpi label="Lost demand" value={s?.lost_demand_pct != null ? `${s.lost_demand_pct}%` : '–'} hint="valid cards refused, lot full"
          tone={s?.lost_demand_pct == null ? '' : s.lost_demand_pct >= 5 ? 'warn' : 'good'} />
        <Kpi label="Sensor uptime" value={s ? `${s.uptime_pct}%` : '–'} hint={!s ? '–' : s.open_failures ? `${s.open_failures} open failure(s)` : 'no open failures'}
          tone={!s ? '' : s.uptime_pct < 99 || s.open_failures ? 'bad' : 'good'} />
      </div>

      <div className="agrid">
        <Panel title="Demand by hour" sub="average % of spots occupied" className="wide" state={busyness}>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hours.map((h) => ({ ...h, label: hh(h.hour) }))} margin={{ top: 12, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="#223140" vertical={false} />
                <XAxis dataKey="label" stroke="#8fa3b8" fontSize={12} tickLine={false} interval="preserveStartEnd" />
                <YAxis stroke="#8fa3b8" fontSize={12} domain={[0, 100]} unit="%" tickLine={false} axisLine={false} />
                <Tooltip {...tip} formatter={(v) => [`${v}%`, 'occupied']} />
                <ReferenceLine y={FULL} stroke="#ff5a4d" strokeDasharray="4 4"
                  label={{ value: 'near full', position: 'insideTopRight', fill: '#ff8a80', fontSize: 11 }} />
                <Bar dataKey="pct" radius={[4, 4, 0, 0]}>
                  {hours.map((h) => <Cell key={h.hour} fill={h.samples ? levelColor(h.pct) : '#2a3948'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="What the data says" sub="findings and suggestions" className="tall" state={{ error: summary.error, loading: waiting, data: null }}>
          <ul className="insights">
            {insights.map((i) => (
              <li key={i.title} className={i.tone}>
                <b>{i.title}</b>
                <span>{i.text}</span>
              </li>
            ))}
            {!insights.length && <li className="mu">Not enough data yet.</li>}
          </ul>
        </Panel>

        <Panel title="Daily demand" sub="cars parked and drivers turned away" className="wide" state={daily}>
          {days === 0 ? <p className="mu">Choose 7 or 30 days to see the trend.</p> : (
            <div className="chart">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={(daily.data || []).map((d) => ({ ...d, label: weekday(d.day) }))} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="#223140" vertical={false} />
                  <XAxis dataKey="label" stroke="#8fa3b8" fontSize={12} tickLine={false} interval="preserveStartEnd" />
                  <YAxis stroke="#8fa3b8" fontSize={12} allowDecimals={false} tickLine={false} axisLine={false} />
                  <Tooltip {...tip} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#8fa3b8' }} />
                  <Bar dataKey="cars" name="Cars parked" fill="#2f6f9f" radius={[4, 4, 0, 0]} />
                  <Line dataKey="turned_away" name="Turned away (full)" stroke="#ff5a4d" strokeWidth={2} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Gate outcomes" sub={s ? `${total} card taps` : ''} state={summary}>
          <div className="stack" aria-hidden="true">
            <i style={{ width: `${share(s?.entered)}%`, background: '#37d67a' }} />
            <i style={{ width: `${share(s?.turned_away)}%`, background: '#f2b84b' }} />
            <i style={{ width: `${share(s?.unknown_cards)}%`, background: '#ff5a4d' }} />
          </div>
          <ul className="legend">
            <li><i style={{ background: '#37d67a' }} />Entered <b>{share(s?.entered)}%</b></li>
            <li><i style={{ background: '#f2b84b' }} />Refused, lot full <b>{share(s?.turned_away)}%</b></li>
            <li><i style={{ background: '#ff5a4d' }} />Unregistered card <b>{share(s?.unknown_cards)}%</b></li>
          </ul>

          <h2 className="sub2">Spot utilisation</h2>
          <div className="bars">
            {spotRows.map((r) => (
              <div key={r.spot} className="barrow">
                <span>{r.spot}</span>
                <div className="track"><div className="fill" style={{ width: `${r.pct ?? 0}%`, background: levelColor(r.pct ?? 0) }} /></div>
                <b>{r.pct ?? 0}%</b>
              </div>
            ))}
            {!spotRows.length && !spots.loading && <p className="mu">No data in this period.</p>}
          </div>
        </Panel>
      </div>
    </div>
  )
}
