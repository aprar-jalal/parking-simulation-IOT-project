import { useEffect, useRef, useState } from 'react'
import mqtt from 'mqtt'
import { MQTT_URL, TOPIC_BASE, SPOTS } from '../config'

const emptySpots = () => Object.fromEntries(SPOTS.map((id) => [id, { status: 'unknown', distance: null, ts: null }]))

// Turns one MQTT message into a short line for the activity log
function describe(key, word, data, mine) {
  if (SPOTS.includes(key)) {
    const d = data && typeof data.distance === 'number' ? ` (${data.distance.toFixed(0)} cm)` : ''
    return { text: `${key} ${word}${d}`, kind: word === 'free' ? 'ok' : word === 'occupied' ? 'no' : 'wait' }
  }
  if (key === 'gate') {
    // card numbers are never shown, only what happened (and "you" for your own card)
    const names = { opened: 'Gate opened', closed: 'Gate closed', denied: 'Card refused', full: 'Lot full, gate stays closed', inside: 'Card refused: already inside' }
    const you = mine ? ' (you)' : ''
    return { text: (names[word] || `Gate ${word}`) + you, kind: word === 'opened' ? 'ok' : word === 'closed' ? '' : 'no' }
  }
  if (key === 'device') return { text: `ESP32 ${word}`, kind: word === 'online' ? 'ok' : 'no' }
  return { text: `${key}: ${word}`, kind: '' }
}

/**
 * Connects the browser to Mosquitto and keeps the live state of the lot.
 * onEvent(e) is called for every message, so the 3D scene can animate it.
 * myCard: the signed-in user's card, to recognise "my" gate events (never displayed).
 */
export default function useParkingLive(onEvent, myCard) {
  const [state, setState] = useState({
    connected: false,
    device: 'unknown',
    spots: emptySpots(),
    gate: null,
    log: [],
  })
  const onEventRef = useRef(onEvent)
  useEffect(() => { onEventRef.current = onEvent }, [onEvent])
  const cardRef = useRef(myCard)
  useEffect(() => { cardRef.current = myCard }, [myCard])

  useEffect(() => {
    // every browser tab needs its own client id
    const client = mqtt.connect(MQTT_URL, {
      clientId: 'najah-web-' + Math.random().toString(16).slice(2, 8),
      reconnectPeriod: 3000,
      connectTimeout: 5000,
    })

    let connectedAt = 0
    client.on('connect', () => {
      connectedAt = Date.now()
      setState((s) => ({ ...s, connected: true }))
      // P1, P2, gate, device. "+" = one level only: not gate/request and gate/decision,
      // those are between the ESP32 and Node-RED and come before the gate really opens
      client.subscribe(TOPIC_BASE + '/+')
    })
    client.on('close', () => setState((s) => ({
      ...s,
      connected: false,
      device: 'unknown', // we can't know until the broker tells us again
      // keep the last status, but it may change while we are away: forget since when
      spots: Object.fromEntries(Object.entries(s.spots).map(([id, x]) => [id, { ...x, ts: null }])),
    })))

    client.on('message', (topic, buf, packet) => {
      const key = topic.split('/').pop() // "P1", "gate", "device"
      const text = buf.toString()

      // the ESP32 sends JSON for spots and the gate, plain text for device
      let data = null
      if (text.trim().startsWith('{')) {
        try { data = JSON.parse(text) } catch { data = null }
      }
      const word = data ? data.status || data.result : text
      const retained = packet.retain // true = an old message the broker kept, not a new event
      // the first 2 s after connecting are "catching up": show the state, don't animate it
      const catchingUp = retained || Date.now() - connectedAt < 2000
      const now = new Date()
      const mine = !!(data && data.uid && cardRef.current && data.uid === cardRef.current)

      setState((s) => {
        const next = { ...s }
        if (SPOTS.includes(key)) {
          // ts = when the spot changed. The ESP32 repeats the same status after a reconnect: keep the old time.
          // A retained message is old, so its time is unknown here (the page takes it from the database).
          const old = s.spots[key]
          const ts = old.status === word ? old.ts : retained ? null : now
          next.spots = { ...s.spots, [key]: { status: word, distance: data ? data.distance : null, ts, seen: true } }
        } else if (key === 'gate') {
          next.gate = { result: word, mine, ts: now }
        } else if (key === 'device') {
          next.device = word
        }
        if (!retained) {
          next.log = [{ ...describe(key, word, data, mine), ts: now, id: now.getTime() + Math.random() }, ...s.log].slice(0, 8)
        }
        return next
      })

      if (onEventRef.current) onEventRef.current({ key, word, data, retained, mine, catchingUp })
    })

    return () => client.end(true)
  }, [])

  return state
}
