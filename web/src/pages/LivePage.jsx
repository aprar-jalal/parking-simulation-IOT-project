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
  inside: ['Already inside', 'This card is already in the lot, so the gate stays closed.', 'no'],
}
export default function LivePage() {
  const { user } = useAuth()
  const first = user.name.replace(/^dr\.?\s+/i, '').split(' ')[0]
  const mountRef = useRef(null)
  const sceneRef = useRef(null)
  const [myCar, setMyCar] = useState({ inside: false }) // is my car in the lot? (Node-RED keeps track)
  const [leaving, setLeaving] = useState(false)
  const [activityTick, setActivityTick] = useState(0) // +1 whenever something happens to my car
  const myCarRef = useRef(myCar)
  useEffect(() => { myCarRef.current = myCar }, [myCar])
  const myPlate = useCallback(() => myCarRef.current.plate || user.plate, [user.plate])

  const checkMyCar = useCallback(() => {
    apiCall('/api/web/mycar').then(setMyCar).catch(() => {})
  }, [])

  // show "Leaving…" for 5 s (time for the car to drive out), then ask Node-RED again
  const leaveTimer = useRef(null)
  const startLeaving = useCallback(() => {
    setLeaving(true)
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
    if (!retained) setTimeout(checkMyCar, key === 'gate' ? 1200 : 800)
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
          scene.addPlate(gone, myPlate())
          scene.showTag(gone, `Leaving · goodbye, ${first}`, 'leave', 5000) // stays while the car drives out
        }
      }
    }
    else if (key === 'gate' && !retained) {
      const label = mine
        ? { opened: `Welcome, ${first}`, full: 'Sorry, the lot is full', denied: 'Your card has no access', inside: 'You are already inside' }[word]
        : { opened: 'Access granted', full: 'Lot full', denied: 'Access denied', inside: 'Already inside' }[word]
      scene.gateEvent(word, {
        seed: mine ? myPlate() : data?.uid, // only picks a colour (my car: always my colour), never shown
        plate: mine ? myPlate() : null,
        spot: data?.spot,
        instant,
        text: label,
        kind: word === 'opened' ? 'ok' : 'no',
      })
    }
  }, [first, myPlate, checkMyCar, startLeaving])

  // my card as the database has it now (Node-RED /mycar), so a card the admin linked later is recognised too
  const live = useParkingLive(onEvent, myCar.card || user.card)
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
    const plate = myCar.plate || user.plate
    sceneRef.current?.markMine(myCar.inside && myCar.confirmed ? myCar.spot : null, plate)
    if (myCar.inside && !myCar.confirmed) sceneRef.current?.showWaiting(plate)
  }, [myCar, user.plate])

  // where is my car? (status only, from the card reader and the spot sensors)
  const phase = leaving ? 'leaving' : !myCar.inside ? 'out' : myCar.confirmed ? 'parked' : 'arriving'
  const STATUS = {
    out: { label: 'Outside', note: 'Tap your card at the gate to enter.' },
    arriving: { label: 'Finding a spot…', note: 'You entered with your card. The first spot that turns occupied is yours.' },
    parked: { label: `Parked in ${myCar.spot}`, note: 'Your spot is free again as soon as you drive away.' },
    leaving: { label: 'Leaving…', note: 'Your spot is free, your car is driving out.' },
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
            <span className="plate">{myCar.plate || user.plate || '–'}</span>
          </div>
          <span className={'carstatus ' + phase} role="status">{STATUS.label}</span>
        </div>
        <p className="mu small">{STATUS.note}</p>

        <div className={'card gate ' + (gate ? gate[2] : '')}>
          <b>{gate ? gate[0] : 'No gate activity yet'}{live.gate?.mine ? ' (you)' : ''}</b>
          <span>{gate ? gate[1] : 'Waiting for a card at the reader.'}</span>
        </div>

        <BestTime />

        <MyActivity refreshKey={activityTick} />
        <p className="mu hint">Drag to rotate, scroll or pinch to zoom.</p>
      </aside>
    </div>
  )
}
