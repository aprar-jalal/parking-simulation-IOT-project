// Test 2: the SG90 servo (the barrier arm)
// Wiring:  orange (signal) -> G13   red (+) -> V5   brown (-) -> GND
// The arm sweeps 0 -> 90 -> 0 degrees. You can also type an angle (0-180) in the
// Serial Monitor and press Enter, to find the best "closed" and "open" angles.
#include <Arduino.h>

const int SERVO_PIN = 13;

// A servo wants a pulse every 20 ms (50 Hz): 0.5 ms = 0 degrees ... 2.4 ms = 180 degrees.
// The ESP32's LEDC hardware makes that pulse for us (16-bit resolution: 0..65535 = 0..20 ms).
void moveTo(int angle)
{
  angle = constrain(angle, 0, 180);
  int pulseUs = map(angle, 0, 180, 500, 2400);
  ledcWrite(SERVO_PIN, (uint32_t)pulseUs * 65535 / 20000);
  Serial.printf("Servo -> %3d degrees (pulse %d us)\n", angle, pulseUs);
}

void setup()
{
  Serial.begin(115200);
  delay(1000);
  Serial.println();
  Serial.println("=== Test 2: servo ===");
  ledcAttach(SERVO_PIN, 50, 16); // 50 Hz, 16-bit
  moveTo(0);
  Serial.println("Sweeping 0 -> 90 -> 0. Type an angle (0-180) + Enter to move it yourself.");
}

bool manual = false;
unsigned long lastMove = 0;
bool gateOpen = false;

void loop()
{
  // an angle typed in the Serial Monitor
  if (Serial.available())
  {
    String line = Serial.readStringUntil('\n');
    line.trim();
    if (line.length())
    {
      manual = true; // stop the automatic sweep
      moveTo(line.toInt());
    }
  }

  // automatic sweep every 2 seconds, like the gate opening and closing
  if (!manual && millis() - lastMove >= 2000)
  {
    lastMove = millis();
    gateOpen = !gateOpen;
    Serial.print(gateOpen ? "Gate OPEN   " : "Gate CLOSED ");
    moveTo(gateOpen ? 90 : 0);
  }
}
