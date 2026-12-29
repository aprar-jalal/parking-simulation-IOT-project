# Smart University Parking System

A small smart car park built with an ESP32: ultrasonic sensors detect free spots, an RFID gate lets in only
approved cards, and a website shows everything live. It runs in the **Wokwi simulator** and on a **real ESP32**.

```
HC-SR04 sensors ┐                                        ┌─► Node-RED ─► PostgreSQL
RFID + servo    ├─ ESP32 ──MQTT──► Mosquitto (1883/9001) ┤      ▲ gate decision, web API
RGB LEDs        ┘     │                                  └─► Website (React, 3D live page)
                      └────HTTP──► ThingSpeak (charts and history)
```

## What it does

- Shows each spot as free (green LED) or occupied (red LED)
- Opens the gate only for an approved card, only when a spot is free, and never twice for the same person
- Saves every event and shows a dashboard, a live 3D page and analytics
- Detects a **broken sensor** (LED off, "Sensor fault") and an **offline ESP32** (MQTT Last Will)
- Keeps working without Wi-Fi, broker or server: the ESP32 then decides with its own card list

## 1. Install (one time)

```powershell
winget install Microsoft.VisualStudioCode
winget install EclipseFoundation.Mosquitto
winget install OpenJS.NodeJS.LTS
winget install Git.Git
code --install-extension platformio.platformio-ide
code --install-extension wokwi.wokwi-vscode
npm install -g node-red
```

Also install **PostgreSQL** (with pgAdmin) from <https://www.postgresql.org/download/>.
Start `node-red` once, stop it with `Ctrl+C`, then add the two extra packages:

```powershell
cd "$HOME\.node-red"
npm install @flowfuse/node-red-dashboard node-red-contrib-postgresql
```

Wokwi needs a free license: in VS Code press `F1` → **Wokwi: Request a new License**.

## 2. Configure (one time)

1. **Secrets:** copy `src/secrets.example.h` to `src/secrets.h` and fill in the Wi-Fi name and password, the laptop's IP
   and the ThingSpeak write key. `secrets.h` is never uploaded to GitHub.
2. **ThingSpeak:** create a channel with field 1 = P1 status, field 2 = P2 status, field 4 = P1 distance,
   field 5 = P2 distance (status: 1 = occupied, 0 = free, -1 = sensor fault). Copy its *Write API Key* into `secrets.h`.
3. **Database:** in pgAdmin create a database `SmartParking`, then run `schema.sql` and `schema-update.sql` in the Query Tool.
   Set a password for the role `parking`.
4. **Node-RED:** start it (step 3.2 below), open the PostgreSQL configuration node, enter the user `parking` and its password, Deploy.
5. **Website:** `cd web`, then `npm install`.

## 3. Run (every time, in this order)

1. **Broker:** right-click `start-broker.bat` → *Run as administrator*
2. **Node-RED:** double-click `start-node-red.bat` (editor <http://localhost:1880>, dashboard <http://localhost:1880/dashboard>)
3. **Website:** `cd web` and `npm run dev`, then open <http://localhost:5173>
   (phone on the same Wi-Fi: `npm run dev -- --host` and open the network address it prints)
4. **ESP32**, one of the two:

| | Simulator (Wokwi) | Real board |
|---|---|---|
| Environment in the VS Code status bar | **`env:esp32dev`** | **`env:real`** |
| Build | `Ctrl+Alt+B` | - |
| Start | open `diagram.json`, `F1` → *Wokwi: Start Simulator* | `Ctrl+Alt+U` (upload, COM5) |
| Occupied when | distance ≤ 100 cm | distance ≤ 10 cm |

## 4. Demo

1. Create an account on the website. **The first account is the administrator.** Create a second one and approve it on *Users*.
2. On *Users*, link a card to the second account. In Wokwi the blue card is `01:02:03:04`.
3. Tap the card: the gate opens for 5 seconds and a car drives in on the live page.
4. Move the P1 distance below 100 cm: LED red, "Parked in P1".
5. Tap the same card again: refused, "Already inside".
6. Move the distance back above 100 cm: the spot is free again.

The nine test cases are in section 10 of `Smart_Parking_Project_Report.docx`.

## MQTT topics (after `najah/parking/A`)

| Topic | From | Content |
|---|---|---|
| `/P1`, `/P2` | ESP32 | `{"status":"occupied","distance":5.2}`: `occupied`, `free` or `unknown` (sensor fault), retained |
| `/gate` | ESP32 | `opened`, `closed`, `denied`, `full`, `inside` |
| `/device` | ESP32 / broker | `online`, `offline` (Last Will), retained |
| `/gate/request` | ESP32 | `{"uid":"01:02:03:04","free":1}` |
| `/gate/decision` | Node-RED | `open`, `denied`, `full`, `inside` |

## Pins

| Part | Pins |
|---|---|
| P1 sensor | TRIG 19, ECHO 21 |
| P2 sensor | TRIG 5, ECHO 18 |
| P1 LED | red 25, green 26 (swapped in code on the real board) |
| P2 LED | red 32, green 33 (swapped in code on the real board) |
| RFID (MFRC522, 3.3 V) | SDA 4, SCK 16, MISO 17, MOSI 23, RST 27 |
| Servo (gate) | PWM 13 |

On the real board each ECHO line needs a voltage divider (1 kΩ in series, 2 kΩ to GND), because ECHO gives 5 V.

## Files

| File | Purpose |
|---|---|
| `src/main.cpp` | ESP32 firmware |
| `diagram.json`, `wokwi.toml` | Wokwi circuit and firmware path |
| `platformio.ini` | the two builds and the libraries |
| `flows.json` | Node-RED flows: *Smart Parking* and *Website API* |
| `schema.sql`, `schema-update.sql`, `assign-real-cards.sql` | database |
| `web/` | React website (see `web/README.md`) |
| `hardware-tests/` | small test programs for single parts |
| `subscriber.py`, `watch-messages.bat` | print the MQTT messages |
| `node-red-*.json` | older or partial exports of the flows; `flows.json` is the current one |

## Troubleshooting

| Problem | Fix |
|---|---|
| Wokwi does not start or shows old behaviour | build `env:esp32dev` first; `env:real` is a different build |
| `MQTT failed, state = -2` | start the broker; allow `mosquitto.exe` in the firewall; run `setup-real-wifi.bat` if the laptop's IP changed |
| Port 1883 already in use | `net stop mosquitto` as administrator |
| Website says "Cannot reach Node-RED" | run `start-node-red.bat` |
| A change in `flows.json` has no effect | restart Node-RED |
