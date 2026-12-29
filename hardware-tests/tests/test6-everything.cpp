// Test 5: sensors + servo + the two RGB LEDs (everything except the RFID reader)
// Wiring (same as Test 2 and Test 3):
//   P1:    VCC -> 5V rail, GND -> GND rail, TRIG -> G19, ECHO -> 1k -> G21 (G21 -> 2k -> GND)
//   P2:    VCC -> 5V rail, GND -> GND rail, TRIG -> G5,  ECHO -> 1k -> G18 (G18 -> 2k -> GND)
//   Servo: orange -> G13, red -> 5V, brown -> GND
//          + a 470-1000 uF capacitor across 5V/GND (long leg to 5V), or a separate 5V supply
//          (without one, the servo moves slowly to keep its current low)
//   LEDs:  P1 red leg -> 220 ohm -> G25, P1 green leg -> 220 ohm -> G26
//          P2 red leg -> 220 ohm -> G32, P2 green leg -> 220 ohm -> G33
//          longest leg (common) -> GND rail   (blue leg not used)
// What it does:
//   At start each LED shows red, then green (self-test).
//   Each spot's LED: GREEN = free, RED = occupied.
//   Hand under P1 or P2 -> the gate opens (90 degrees).
//   Take it away        -> 2 seconds later the gate closes (0 degrees).
//   Type an angle (0-180) + Enter to move the servo yourself, or "auto" to go back.
#include <Arduino.h>
#include <esp_system.h>

const int TRIG[2] = {19, 5};
const int ECHO[2] = {21, 18};
const char *NAME[2] = {"P1", "P2"};
const float OCCUPIED_MAX = 10.0; // cm: closer than this = something is there

// RGB LEDs: {red pin, green pin} for P1 and P2
const int LED_R[2] = {25, 32};
const int LED_G[2] = {26, 33};
// Most RGB LEDs are "common cathode" (longest leg to GND). If yours lights the
// WRONG colour (red when it should be green, or both on), it is "common anode":
// move its longest leg to the 3V3 pin instead of GND and set this to true.
const bool COMMON_ANODE = false;

const int SERVO_PIN = 13;
const int CLOSED_ANGLE = 0;
const int OPEN_ANGLE = 90;
const unsigned long CLOSE_DELAY_MS = 2000; // wait this long after the hand is gone

bool gateOpen = false;
bool manual = false;
unsigned long lastSeen = 0; // last time a sensor saw something
unsigned long lastMove = 0; // last time the servo moved

// ---------- sensors (same as Test 3) ----------
float readOnce(int trig, int echo)
{
  digitalWrite(trig, LOW);
  delayMicroseconds(2);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);
  unsigned long us = pulseIn(echo, HIGH, 30000);
  if (us == 0) return -1;
  return us * 0.0343 / 2;
}

float readDistance(int trig, int echo)
{
  float a = readOnce(trig, echo); delay(30);
  float b = readOnce(trig, echo); delay(30);
  float c = readOnce(trig, echo);
  return max(min(a, b), min(max(a, b), c)); // median of 3
}

// ---------- LEDs ----------
void setLed(int i, bool red, bool green)
{
  digitalWrite(LED_R[i], red != COMMON_ANODE ? HIGH : LOW);
  digitalWrite(LED_G[i], green != COMMON_ANODE ? HIGH : LOW);
}

// ---------- servo (same as Test 2) ----------
int currentAngle = -1; // -1 = not known yet

void writeAngle(int angle)
{
  int pulseUs = map(angle, 0, 180, 500, 2400);
  ledcWrite(SERVO_PIN, (uint32_t)pulseUs * 65535 / 20000);
}

// Move SLOWLY (2 degrees every 15 ms) instead of jumping.
// A jump makes the servo pull a big burst of current, which can reset the ESP32
// when there is no capacitor. Small steps keep the current low.
void moveTo(int angle)
{
  angle = constrain(angle, 0, 180);
  if (currentAngle < 0) currentAngle = angle; // first time: just go there
  int step = (angle > currentAngle) ? 2 : -2;
  while (abs(angle - currentAngle) > 2)
  {
    currentAngle += step;
    writeAngle(currentAngle);
    delay(15);
  }
  currentAngle = angle;
  writeAngle(angle);
  lastMove = millis();
  Serial.printf(">> Servo -> %d degrees\n", angle);
}

// Why did the board start? A BROWNOUT means the power dipped (usually the servo).
void printResetReason()
{
  esp_reset_reason_t r = esp_reset_reason();
  Serial.print("Reset reason: ");
  switch (r)
  {
  case ESP_RST_POWERON:  Serial.println("power on (USB plugged in)"); break;
  case ESP_RST_EXT:      Serial.println("EN button"); break;
  case ESP_RST_SW:       Serial.println("software / after upload"); break;
  case ESP_RST_BROWNOUT: Serial.println("BROWNOUT  <-- power dipped! Add the capacitor or a separate 5V for the servo"); break;
  case ESP_RST_PANIC:    Serial.println("crash (panic)"); break;
  default:               Serial.printf("other (%d)\n", (int)r); break;
  }
}

void setup()
{
  Serial.begin(115200);
  delay(1000);
  Serial.println();
  Serial.println("=== Test 5: sensors + servo + LEDs ===");
  printResetReason();

  for (int i = 0; i < 2; i++)
  {
    pinMode(TRIG[i], OUTPUT);
    pinMode(ECHO[i], INPUT);
  }
  // LED self-test: red, then green, then off
  for (int i = 0; i < 2; i++)
  {
    pinMode(LED_R[i], OUTPUT);
    pinMode(LED_G[i], OUTPUT);
  }
  Serial.println("LED test: both RED...");
  setLed(0, true, false); setLed(1, true, false); delay(1000);
  Serial.println("LED test: both GREEN...");
  setLed(0, false, true); setLed(1, false, true); delay(1000);
  setLed(0, false, false); setLed(1, false, false);

  ledcAttach(SERVO_PIN, 50, 16); // 50 Hz, 16-bit
  moveTo(CLOSED_ANGLE);
  Serial.println("Put your hand under P1 or P2 to open the gate.");
}

void loop()
{
  // 1) commands typed in the Serial Monitor
  if (Serial.available())
  {
    String line = Serial.readStringUntil('\n');
    line.trim();
    if (line == "auto")
    {
      manual = false;
      Serial.println("Back to automatic.");
    }
    else if (line.length())
    {
      manual = true;
      moveTo(line.toInt());
    }
  }

  // 2) give the servo half a second to finish moving before measuring again
  if (millis() - lastMove < 500) return;

  // 3) read both sensors
  bool somethingThere = false;
  for (int i = 0; i < 2; i++)
  {
    float d = readDistance(TRIG[i], ECHO[i]);
    bool occupied = (d > 0 && d <= OCCUPIED_MAX);
    if (occupied) somethingThere = true;
    setLed(i, occupied, !occupied); // red = occupied, green = free
    if (d < 0) Serial.printf("%s: no echo        ", NAME[i]);
    else Serial.printf("%s: %6.1f cm %-8s ", NAME[i], d, occupied ? "OCCUPIED" : "free");
    delay(60);
  }
  Serial.printf("| gate %s%s\n", gateOpen ? "OPEN" : "CLOSED", manual ? " (manual)" : "");

  // 4) open / close the gate (only when it needs to change)
  if (somethingThere) lastSeen = millis();
  if (!manual)
  {
    if (somethingThere && !gateOpen)
    {
      gateOpen = true;
      moveTo(OPEN_ANGLE);
    }
    else if (!somethingThere && gateOpen && millis() - lastSeen > CLOSE_DELAY_MS)
    {
      gateOpen = false;
      moveTo(CLOSED_ANGLE);
    }
  }

  delay(200);
}
