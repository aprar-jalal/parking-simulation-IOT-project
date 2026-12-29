// Test 5: the two RGB LEDs only
// Wiring:
//   P1 LED: red leg -> 220 ohm -> G25   green leg -> 220 ohm -> G26
//   P2 LED: red leg -> 220 ohm -> G32   green leg -> 220 ohm -> G33
//   longest leg (common) of each LED -> GND rail   (blue leg not used)
// It lights ONE colour at a time, 1.5 s each, and prints which one should be on.
#include <Arduino.h>

const int PINS[4] = {25, 26, 32, 33};
const char *NAMES[4] = {"P1 RED   (G25)", "P1 GREEN (G26)", "P2 RED   (G32)", "P2 GREEN (G33)"};

// If the LED lights when it should be OFF (and goes off when it should be ON),
// your LED is "common anode": move its longest leg to 3V3 and set this to true.
const bool COMMON_ANODE = false;

void ledWrite(int pin, bool on)
{
  digitalWrite(pin, (on != COMMON_ANODE) ? HIGH : LOW);
}

void allOff()
{
  for (int i = 0; i < 4; i++) ledWrite(PINS[i], false);
}

void setup()
{
  Serial.begin(115200);
  delay(1000);
  for (int i = 0; i < 4; i++) pinMode(PINS[i], OUTPUT);
  allOff();
  Serial.println();
  Serial.println("=== Test 5: RGB LEDs ===");
}

void loop()
{
  for (int i = 0; i < 4; i++)
  {
    allOff();
    ledWrite(PINS[i], true);
    Serial.printf("Now ON: %s\n", NAMES[i]);
    delay(1500);
  }
  allOff();
  Serial.println("All OFF");
  Serial.println("-----");
  delay(1500);
}
