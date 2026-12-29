// Everything you may need to change in one place.

// Mosquitto's WebSocket listener (see mosquitto-local.conf: "listener 9001 / protocol websockets").
// Browsers cannot speak plain MQTT on 1883, only MQTT over WebSockets.
// Same computer that serves this page: localhost on the laptop, the laptop's IP on a phone.
export const MQTT_URL = `ws://${window.location.hostname}:9001`

// Same topics the ESP32 publishes to
export const TOPIC_BASE = 'najah/parking/A'

// Parking spots shown on the website (must match SPOT_IDS in main.cpp)
export const SPOTS = ['P1', 'P2']

// Node-RED REST API. Empty = same address as the website (Vite forwards /api to Node-RED).
// If you serve the built site somewhere else, put 'http://localhost:1880' here.
export const API_BASE = ''
