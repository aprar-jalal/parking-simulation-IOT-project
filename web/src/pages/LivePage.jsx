import { useCallback, useEffect, useRef, useState } from 'react'
import ParkingScene from '../scene/ParkingScene'
import useParkingLive from '../hooks/useParkingLive'
import BestTime from '../components/BestTime'
import MyActivity from '../components/MyActivity'
import { apiCall, useAuth } from '../auth/AuthContext'
import { SPOTS } from '../config'

const time = (d) => (d ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '')
const GATE_TEXT = {
  opened: ['Gate open', 'Access granted, the car can enter.', 'ok'],
  closed: ['Gate closed', 'Waiting for the next card.', ''],
  denied: ['Card refused', 'This card has no access.', 'no'],
  full: ['Lot full', 'Access granted but there is no free spot.', 'no'],
}
const TAP_TEXT = {
  opened: (r) => `Gate opened. Spot ${r.spot} is reserved for you for 60 s.`,
  full: () => 'The lot is full right now. Check the best time below.',
  denied: () => 'Your card has no access yet. Ask the admin.',
}

export default function LivePage() {
  const { user } = useAuth()
  const first = user.name.replace(/^dr\.?\s+/i, '').split(' ')[0]
  const mountRef = useRef(null)
  const sceneRef = useRef(null)
  const [tap, setTap] = useState(null) // result of "drive to the gate"
  const [busy, setBusy] = useState(false)
  const [myCar, setMyCar] = useState({ inside: false }) // is my car in the lot? (Node-RED keeps track)
  const [leaving, setLeaving] = useState(false)
  const [activityTick, setActivityTick] = useState(0) // +1 whenever something happens to my car
  const myCarRef = useRef(myCar)
  useEffect(() => { myCarRef.current = myCar }, [myCar])

  const checkMyCar = useCallback(() => {
    apiCall('/api/web/mycar').then(setMyCar).catch(() => {})
  }, [])

  // show "Leaving…" for 5 s (time for the car to drive out), then ask Node-RED again
  const leaveTimer = useRef(null)
  const startLeaving = useCallback(() => {
    setLeaving(true)
    setTap(null) // the old "gate opened" message is not true any more
    clearTimeout(leaveTimer.current)
    leaveTimer.current = setTimeout(() => { setLeaving(false); checkMyCar() }, 5000)
  }, [checkMyCar])
  useEffect(() => () => clearTimeout(leaveTimer.current), [])

  // every MQTT message -> tell the 3D scene (without ever showing a card number)
  const onEvent = useCallback(({ key, word, data, retained, mine, catchingUp }) => {
    const scene = sceneRef.current
    if (!scene) return
    // page just opened, or the tab is in the background: no animations, only the result
    const instant = catchingUp || document.hidden
    if (!retained) setTimeout(checkMyCar, 800)
    // my gate taps, and my spot changing, go into "My activity"
    if (!retained && ((key === 'gate' && mine) || (myCarRef.current.inside && myCarRef.current.spot === key))) {
      setActivityTick((n) => n + 1)
    }
    if (SPOTS.includes(key)) {
      const gone = scene.setSpot(key, word, instant)
      // my spot became free: my car is leaving (Leave button, or the real sensor saw it drive away)
      if (!retained && word === 'free' && myCarRef.current.inside && myCarRef.current.spot === key) {
        startLeaving()
        if (gone) {
          scene.addPlate(gone, user.plate)
          scene.showTag(gone, `Goodbye, ${first}`, 'ok')
        }
      }
    }
    else if (key === 'gate' && !retained) {
      const label = mine
        ? { opened: `Welcome, ${first}`, full: 'Sorry, the lot is full', denied: 'Your card has no access' }[word]
        : { opened: 'Access granted', full: 'Lot full', denied: 'Access denied' }[word]
      scene.gateEvent(word, {
        seed: data?.uid, // only picks a colour, never shown
        plate: mine ? user.plate : null,
        spot: data?.spot,
        instant,
        text: label,
        kind: word === 'opened' ? 'ok' : 'no',
      })
    }
  }, [first, user.plate, checkMyCar, startLeaving])

  const live = useParkingLive(onEvent, user.card)
  const liveRef = useRef(live)
  useEffect(() => { liveRef.current = live }, [live])

  // create the 3D scene once, and remove it when we leave the page
  useEffect(() => {
    const scene = new ParkingScene(mountRef.current)
    sceneRef.current = scene
    for (const id of SPOTS) scene.setSpot(id, liveRef.current.spots[id].status, true)
    return () => { scene.dispose(); sceneRef.current = null }
  }, [])

  // back to this tab after a while: jump to what is true now instead of replaying every car
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden && sceneRef.current) sceneRef.current.snap(liveRef.current.spots)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // on open and every 15 s: is my car inside? (also shows my plate on my parked car after a reload)
  useEffect(() => {
    checkMyCar()
    const t = setInterval(checkMyCar, 15000)
    return () => clearInterval(t)
  }, [checkMyCar])
  useEffect(() => {
    if (myCar.inside && myCar.confirmed) sceneRef.current?.markMine(myCar.spot, user.plate)
  }, [myCar, user.plate])

  // "Leave the lot": Node-RED reports my spot as free, my car drives out
  async function leaveLot() {
    setBusy(true)
    setTap(null)
    try {
      await apiCall('/api/web/gate/leave', {})
      startLeaving()
    } catch (e) {
      setTap({ kind: 'no', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  // "Drive to the gate": Node-RED checks my account and the free spots, then publishes the gate event
  async function driveToGate() {
    setBusy(true)
    setTap(null)
    try {
      const r = await apiCall('/api/web/gate/tap', {})
      setTap({ kind: r.result === 'opened' ? 'ok' : 'no', text: TAP_TEXT[r.result](r) })
      if (r.result === 'opened') {
        setMyCar({ inside: true, spot: r.spot, confirmed: false })
        setTimeout(checkMyCar, 7000) // Node-RED reports me parked after about 6 s
      }
    } catch (e) {
      setTap({ kind: 'no', text: e.message })
    } finally {
      setTimeout(() => setBusy(false), 1500)
    }
  }

  // where is my car? out -> arriving -> parked -> leaving -> out
  const phase = leaving ? 'leaving' : !myCar.inside ? 'out' : myCar.confirmed ? 'parked' : 'arriving'
  const BUTTON = {
    out: { label: 'Drive to the gate', action: driveToGate, note: null },
    arriving: { label: `Parking in ${myCar.spot}…`, action: null, note: `Driving to spot ${myCar.spot}…` },
    parked: { label: 'Leave the lot', action: leaveLot, note: `Your car is parked in ${myCar.spot}.` },
    leaving: { label: 'Leaving…', action: null, note: 'Driving out of the lot…' },
  }[phase]

  const free = SPOTS.filter((id) => live.spots[id].status === 'free').length
  const gate = live.gate ? GATE_TEXT[live.gate.result] || [live.gate.result, '', ''] : null

  return (
    <div className="live">
      <div className="scene" ref={mountRef} />

      <aside className="panel">
        <div className="pills">
          <span className={'pill ' + (live.connected ? 'ok' : 'no')}>
            <i /> {live.connected ? 'Live' : 'Connecting…'}
          </span>
          <span className={'pill ' + (live.device === 'online' ? 'ok' : live.device === 'offline' ? 'no' : '')}>
            <i /> Sensors {live.device}
          </span>
        </div>

        <h1>Parking lot A</h1>
        <p className="big"><b>{free}</b> of {SPOTS.length} spots free</p>

        <div className="spots">
          {SPOTS.map((id) => (
            <div key={id} className={'spot ' + live.spots[id].status}>
              <b>{id}</b>
              <span className="st">{live.spots[id].status}</span>
              <span className="mu">{live.spots[id].ts ? `since ${time(live.spots[id].ts)}` : '–'}</span>
            </div>
          ))}
        </div>

        <div className="mycar">
          <div>
            <span className="mu small">Your car</span>
            <span className="plate">{user.plate || '–'}</span>
          </div>
          <button className={'primary ' + phase} onClick={BUTTON.action || undefined}
            disabled={busy || !BUTTON.action || !live.connected}>
            {busy ? 'Please wait…' : BUTTON.label}
          </button>
        </div>
        {tap && (tap.kind === 'no' || phase === 'out')
          ? <p className={tap.kind === 'ok' ? 'okmsg small' : 'err small'}>{tap.text}</p>
          : BUTTON.note && <p className={'small ' + (phase === 'parked' ? 'okmsg' : 'mu')}>{BUTTON.note}</p>}

        <div className={'card gate ' + (gate ? gate[2] : '')}>
          <b>{gate ? gate[0] : 'No gate activity yet'}{live.gate?.mine ? ' (you)' : ''}</b>
          <span>{gate ? gate[1] : 'Tap a card at the reader, or drive your car to the gate.'}</span>
        </div>

        <BestTime />

        <MyActivity refreshKey={activityTick} />
        <p className="mu hint">Drag to rotate, scroll or pinch to zoom.</p>
      </aside>
    </div>
  )
}
