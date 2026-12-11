# Smart University Parking System — ESP32 + MQTT + Node-RED

ESP32 simulation (2 parking spots, RGB LEDs, RFID gate with servo) built with
PlatformIO and simulated with **Wokwi for VS Code**. The ESP32 publishes over MQTT to a
**local Mosquitto broker** on this laptop; **Node-RED** shows a live dashboard.
ThingSpeak is kept as an online backup for history.

```
ESP32 (Wokwi) ──MQTT──► Mosquitto (localhost:1883) ──► Node-RED dashboard
                                                   └──► mosquitto_sub / subscriber.py
              ──HTTP──► ThingSpeak (backup)
```

## Install (one time)

Run in **PowerShell**:

```powershell
# Programs
winget install Microsoft.VisualStudioCode
winget install EclipseFoundation.Mosquitto
winget install OpenJS.NodeJS.LTS
winget install Python.Python.3.12
winget install Git.Git

# VS Code extensions (open a NEW PowerShell after installing VS Code)
code --install-extension platformio.platformio-ide
code --install-extension wokwi.wokwi-vscode

# Node-RED + dashboard
npm install -g node-red
cd "$HOME\.node-red"
npm install @flowfuse/node-red-dashboard

# Python MQTT library (for subscriber.py)
pip install paho-mqtt
```

- The ESP32 libraries (**PubSubClient**, **MFRC522**, **ESP32Servo**) install automatically
  from `platformio.ini` on the first build.
- `.node-red` is created the first time you run `node-red`. If the `cd` fails, run `node-red`
  once, stop it with `Ctrl+C`, then run the two dashboard lines again.
- **Wokwi license:** in VS Code press `F1` → **Wokwi: Request a new License** →
  **GET YOUR LICENSE** in the browser → confirm. (Free personal 30-day license; renew it the same way.)

## Run (every time)

Start them in this order, each in its own window.

**1. Local broker** — PowerShell **as Administrator** (or right-click `start-broker.bat` → Run as administrator):

```powershell
net stop mosquitto
cd "$HOME\Documents\smart-parking-wokwi"
& "C:\Program Files\Mosquitto\mosquitto.exe" -c mosquitto-local.conf -v
```

**2. Watch the MQTT messages** (or double-click `watch-messages.bat`):

```powershell
& "C:\Program Files\Mosquitto\mosquitto_sub.exe" -h localhost -t "najah/parking/A/#" -v
```

**3. Node-RED:**

```powershell
node-red
```

- Editor: <http://localhost:1880> — import `node-red-flow-simple.json` (☰ → Import) and click **Deploy**.
- Dashboard: <http://localhost:1880/dashboard>

**4. Python subscriber (optional):**

```powershell
cd "$HOME\Documents\smart-parking-wokwi"
python subscriber.py
```

**5. Simulation** — in VS Code with this folder open:

- Build: `Ctrl + Alt + B` (wait for `[SUCCESS]`)
- Simulate: `F1` → **Wokwi: Start Simulator**

## Expected

- Serial Monitor: `Connecting to MQTT broker host.wokwi.internal ...` → `MQTT connected!`
- Messages: `najah/parking/A/device online`, `.../P1 occupied`, `.../P2 free`, `.../gate opened`
- Dashboard: free-spots gauge, Parking P1 / P2 state, Gate Open / Closed

## MQTT topics

| Topic | Values |
|---|---|
| `najah/parking/A/P1`, `najah/parking/A/P2` | `occupied`, `free`, `unknown` (retained) |
| `najah/parking/A/gate` | `opened`, `closed`, `full`, `denied` |
| `najah/parking/A/device` | `online`, `offline` (Last Will) |

## Pins

| Part | Pins |
|---|---|
| P1 sensor | TRIG 19, ECHO 21 |
| P2 sensor | TRIG 5, ECHO 18 |
| P1 LED | red 25, green 26 |
| P2 LED | red 32, green 33 |
| RFID (MFRC522) | SDA 4, SCK 16, MISO 17, MOSI 23, RST 27 |
| Servo (gate) | PWM 13 |

Only the Blue card (`01:02:03:04`) is allowed; the gate opens only if at least one spot is free,
then closes after 3 seconds.

## Files

| File | Purpose |
|---|---|
| `src/main.cpp` | ESP32 code |
| `diagram.json` | Wokwi circuit |
| `platformio.ini` | Board and libraries |
| `wokwi.toml` | Tells Wokwi where the built firmware is |
| `mosquitto-local.conf` | Local broker settings (port 1883) |
| `start-broker.bat`, `watch-messages.bat` | Shortcuts for steps 1 and 2 |
| `node-red-flow-simple.json` | Node-RED dashboard flow |
| `subscriber.py` | Python subscriber on the laptop |

## Troubleshooting

- `MQTT failed, state = -2`: the broker is not running, or Windows Firewall blocks it → start the
  broker as administrator and allow `mosquitto.exe`.
- `host.wokwi.internal` only works in **Wokwi for VS Code**. In Wokwi in the browser use
  `test.mosquitto.org` instead.
- Port 1883 already in use: run `net stop mosquitto` as administrator.
- Node-RED MQTT node shows "disconnected": start the broker first.
