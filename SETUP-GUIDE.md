# Smart Parking — Setup Guide

> This guide covers the simulator and Node-RED only. The complete steps (database, website, real board) are in `README.md`.

Everything you need to install, and the steps to run the project.

---

## 1. Programs to download

| Program | Why | Download command (PowerShell) |
|---|---|---|
| Visual Studio Code | Code editor | `winget install Microsoft.VisualStudioCode` |
| Mosquitto | Local MQTT broker | `winget install EclipseFoundation.Mosquitto` |
| Node.js (LTS) | Needed to run Node-RED | `winget install OpenJS.NodeJS.LTS` |
| Python 3 | Runs `subscriber.py` | `winget install Python.Python.3.12` |
| Git | Upload the project to GitHub | `winget install Git.Git` |

After installing, **close and reopen PowerShell** so the new commands are recognized.

---

## 2. VS Code extensions

| Extension name (search in VS Code) | Extension ID | Why |
|---|---|---|
| **PlatformIO IDE** | `platformio.platformio-ide` | Builds the ESP32 code and installs the libraries |
| **Wokwi Simulator** | `wokwi.wokwi-vscode` | Simulates the circuit and connects it to the local broker |

Install from PowerShell:

```powershell
code --install-extension platformio.platformio-ide
code --install-extension wokwi.wokwi-vscode
```

Or in VS Code: **Extensions** (Ctrl+Shift+X) → search the name → **Install**.

**Wokwi license (one time):** in VS Code press `F1` → **Wokwi: Request a new License** →
click **GET YOUR LICENSE** in the browser → confirm. It is free for 30 days; renew it the same way.

---

## 3. ESP32 libraries

| Library | PlatformIO name | Why |
|---|---|---|
| PubSubClient (Nick O'Leary) | `knolleary/PubSubClient` | MQTT |
| MFRC522 (Miguel Balboa) | `miguelbalboa/MFRC522` | RFID card reader |
| ESP32Servo | `madhephaestus/ESP32Servo` | Gate servo |
| WiFi, HTTPClient, SPI | built into the ESP32 | Wi-Fi, ThingSpeak, RFID communication |

These are already listed in `platformio.ini` and **install automatically** on the first build.
(In Wokwi in the browser, add PubSubClient, MFRC522 and ESP32Servo in the **Library Manager**.)

---

## 4. Node-RED and its dashboard

```powershell
npm install -g node-red
node-red
```

Stop it with `Ctrl+C` after it starts once (this creates the `.node-red` folder), then:

```powershell
cd "$HOME\.node-red"
npm install @flowfuse/node-red-dashboard
```

| Package | Why |
|---|---|
| `node-red` | Node-RED itself |
| `@flowfuse/node-red-dashboard` | Dashboard widgets (gauge, text) |

---

## 5. Python library

```powershell
pip install paho-mqtt
```

| Package | Why |
|---|---|
| `paho-mqtt` | MQTT for `subscriber.py` |

---

## 6. Steps to run the app

Start each step in its **own window**, in this order.

### Step 1 — Start the local broker
Open **PowerShell as Administrator** (or right-click `start-broker.bat` → **Run as administrator**):

```powershell
net stop mosquitto
cd "$HOME\Documents\smart-parking-wokwi"
& "C:\Program Files\Mosquitto\mosquitto.exe" -c mosquitto-local.conf -v
```

Keep this window open — it is the broker.

### Step 2 — Watch the messages (optional)
Double-click `watch-messages.bat`, or:

```powershell
& "C:\Program Files\Mosquitto\mosquitto_sub.exe" -h localhost -t "najah/parking/A/#" -v
```

### Step 3 — Start Node-RED

```powershell
node-red
```

1. Open <http://localhost:1880>
2. ☰ → **Import** → select `node-red-flow-simple.json` → **Import**
3. Click **Deploy**
4. Open the dashboard: <http://localhost:1880/dashboard>

### Step 4 — Python subscriber (optional)

```powershell
cd "$HOME\Documents\smart-parking-wokwi"
python subscriber.py
```

### Step 5 — Run the simulation
1. Open VS Code → **File → Open Folder** → `Documents\smart-parking-wokwi`
2. Select **env:esp32dev** in the status bar, then build: press `Ctrl + Alt + B` and wait for `[SUCCESS]`
3. Simulate: press `F1` → **Wokwi: Start Simulator**

---

## 7. How to test

| Action in the simulation | Result |
|---|---|
| Move a sensor slider below 100 cm | Spot becomes **Occupied**, LED red |
| Move a sensor slider above 100 cm | Spot becomes **Free**, LED green |
| Click the RFID reader → **Blue card** → **Tap**, with a free spot | Gate **Open**, closes after 5 s |
| Blue card when both spots are occupied | Gate stays **Closed** (parking full) |
| Any other card | Gate stays **Closed** (access denied) |

---

## 8. If something goes wrong

| Problem | Fix |
|---|---|
| `MQTT failed, state = -2` | Broker not running → do Step 1; allow `mosquitto.exe` in Windows Firewall |
| Port 1883 already in use | Run `net stop mosquitto` as Administrator |
| Node-RED MQTT node says "disconnected" | Start the broker (Step 1) first |
| `host.wokwi.internal` fails | It works only in Wokwi for VS Code; in the browser use `test.mosquitto.org` |
| `code`, `node-red` or `pip` not recognized | Close and reopen PowerShell after installing |
