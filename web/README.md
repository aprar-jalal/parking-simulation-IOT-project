# Smart Parking website (React + Vite)

Sign in first. **The first account you create becomes the admin**; later accounts wait until the admin approves them
(Users page). Every account gets a mock card and a mock car plate for the simulation.

| Page | Who | Data comes from |
|---|---|---|
| **Live** (3D lot, your car, best time to come) | everybody | **Mosquitto** over WebSockets (`ws://localhost:9001`) + `/api/web/busyness` |
| **Analytics** (business KPIs + findings) | admin | **PostgreSQL**, through the **Node-RED API** (`/api/web/...`) |
| **Users** (approve accounts, link a real card) | admin | `/api/web/admin/...` |

Card numbers and names are never shown on the Live or Analytics pages; Analytics only shows totals, averages and percentages.

```
ESP32 ──MQTT 1883──► Mosquitto ──WebSocket 9001──► Live page (mqtt.js)
                         │
                         └──► Node-RED ──► PostgreSQL ──► /api/web/* ──► Analytics page (fetch)
```

## Before you start (once)

1. **Mosquitto must also listen for WebSockets.** `mosquitto-local.conf` needs:
   ```
   listener 1883
   allow_anonymous true

   listener 9001
   protocol websockets
   ```
   Restart the broker with `start-broker.bat`.
2. **PostgreSQL:** run `schema-update.sql` once in pgAdmin (adds the `car_plate` column).
3. **Node-RED:** delete the old *Website API* tab, import `node-red-website-api.json`, Deploy.
   Test: `http://localhost:1880/api/web/state` should answer `{"error":"Please sign in"}`.

## Run

```powershell
cd web
npm install        # first time only
npm run dev        # opens on http://localhost:5173
```

Open it on your phone (same Wi-Fi): `npm run dev -- --host`, then use the Network address it prints.
The live data uses the same address by itself (`MQTT_URL` in `src/config.js`). If the phone stays on "Connecting…",
allow port 9001 (`mosquitto.exe`) in Windows Firewall.

## Files

| File | What it does |
|---|---|
| `src/config.js` | Broker address, topics, spot list, API address |
| `src/hooks/useParkingLive.js` | Connects to Mosquitto, keeps the live state (spots, gate, ESP32, log) |
| `src/hooks/useApi.js` | Calls one Node-RED API and refreshes it every minute |
| `src/auth/AuthContext.jsx` | Who is signed in, and `apiCall()` used for every API request |
| `src/scene/ParkingScene.js` | The 3D lot (three.js): slots, sensors, barrier, cars and their animations |
| `src/cardColor.js` | Card number -> fixed car colour, the same for every user (the `state` query has the same formula) |
| `src/pages/LivePage.jsx` | 3D scene + the info panel |
| `src/components/BestTime.jsx` | "Best time to come": free spots now + the usual busyness |
| `src/components/MyActivity.jsx` | Your own gate taps and parking history |
| `src/pages/AnalyticsPage.jsx` | KPI cards, charts (recharts) and tables |
| `src/App.jsx` | Top menu and the two routes |
| `src/index.css` | All styles, incl. tablet and phone layouts |
| `vite.config.js` | Forwards `/api` to Node-RED (port 1880) while developing |

## API (Node-RED, tab "Website API")

| Endpoint | Who | Returns |
|---|---|---|
| `POST /api/web/auth/register` | anyone | creates an account (first one = admin) with a mock card + plate |
| `POST /api/web/auth/login` / `logout`, `GET /api/web/auth/me` | anyone | session cookie `sid` (httpOnly, 8 h) |
| `GET /api/web/state` | signed in | newest status of every spot, since when, and the colour code of the parked card (never the card number) |
| `GET /api/web/busyness?days=30` | signed in | average % occupied per hour of the day |
| `GET /api/web/mycar` | signed in | is my car inside, in which spot, my card and plate as they are now |
| `GET /api/web/myactivity` | signed in | my last 15 events (gate taps, parked, left) |
| `GET /api/web/summary`, `daily`, `spots` `?days=0/7/30` | admin | business KPIs, cars per day, % use per spot |
| `GET /api/web/admin/users`, `POST /api/web/admin/user` | admin | list users, approve / reject, set card |
