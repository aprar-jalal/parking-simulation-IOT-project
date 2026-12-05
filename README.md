# Smart University Parking System — PlatformIO + Wokwi for VS Code

ESP32 simulation (2 parking spots, LEDs, RFID gate with servo) that publishes to a
**local Mosquitto broker** on this laptop. ThingSpeak is kept as a backup for history.

## One-time setup
1. Install **VS Code**.
2. In VS Code Extensions, install **PlatformIO IDE** and **Wokwi Simulator**.
3. Press `F1` → **Wokwi: Request a new License** → **GET YOUR LICENSE** in the browser → confirm.
   (Free personal 30-day license; renew it the same way when it expires.)

## Run
1. Right-click `start-broker.bat` → **Run as administrator**. Keep that window open (it is the broker).
2. Double-click `watch-messages.bat` to see the messages arrive.
3. Open this folder in VS Code (File → Open Folder).
4. PlatformIO: **Build** (✓ in the bottom bar). The first build downloads the ESP32 platform and libraries.
5. Open `diagram.json`, or press `F1` → **Wokwi: Start Simulator**.

## Expected
- Serial: `Connecting to MQTT broker host.wokwi.internal ... MQTT connected!`
- watch-messages window: `najah/parking/A/device online`, `.../P1 occupied`, `.../P2 free`, `.../gate opened`

## Pins
| Part | Pins |
|---|---|
| P1 sensor | TRIG 19, ECHO 21 |
| P2 sensor | TRIG 5, ECHO 18 |
| P1 LED | red 25, green 26 |
| P2 LED | red 32, green 33 |
| RFID | SDA 4, SCK 16, MISO 17, MOSI 23, RST 27 |
| Servo (gate) | PWM 13 |

## Troubleshooting
- `MQTT failed, state = -2`: the broker is not running, or Windows Firewall blocks it → run `start-broker.bat` as administrator and allow `mosquitto.exe` when Windows asks.
- Port 1883 in use: run `net stop mosquitto` as administrator.
- Only the Blue card (01:02:03:04) is allowed; the gate opens only if at least one spot is free.
