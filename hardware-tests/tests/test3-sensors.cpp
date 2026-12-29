// Test 3: the two HC-SR04 ultrasonic sensors
// Wiring:
//   P1: VCC -> 5V rail, GND -> GND rail, TRIG -> G19, ECHO -> 1k -> G21 (G21 -> 2k -> GND)
//   P2: VCC -> 5V rail, GND -> GND rail, TRIG -> G5,  ECHO -> 1k -> G18 (G18 -> 2k -> GND)
#include <Arduino.h>

const int TRIG[2] = {19, 5};
const int ECHO[2] = {21, 18};
const char *NAME[2] = {"P1", "P2"};
const float OCCUPIED_MAX = 10.0; // cm

// One measurement: a 10 us pulse on TRIG, then time how long ECHO stays HIGH.
float readOnce(int trig, int echo)
{
  digitalWrite(trig, LOW);
  delayMicroseconds(2);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);
  unsigned long us = pulseIn(echo, HIGH, 30000); // give up after 30 ms
  if (us == 0) return -1;                        // no echo came back
  return us * 0.0343 / 2;                        // sound: 0.0343 cm/us, there and back
}

// Median of 3 readings, so one bad reading doesn't count.
float readDistance(int trig, int echo)
{
  float a = readOnce(trig, echo); delay(30);
  float b = readOnce(trig, echo); delay(30);
  float c = readOnce(trig, echo);
  return max(min(a, b), min(max(a, b), c));
}

void setup()
{
  Serial.begin(115200);
  delay(1000);
  for (int i = 0; i < 2; i++)
  {
    pinMode(TRIG[i], OUTPUT);
    pinMode(ECHO[i], INPUT);
  }
  Serial.println();
  Serial.println("=== Test 3: ultrasonic sensors ===");
}

void loop()
{
  for (int i = 0; i < 2; i++)
  {
    float d = readDistance(TRIG[i], ECHO[i]);
    if (d < 0) Serial.printf("%s: no echo (check wiring)   ", NAME[i]);
    else Serial.printf("%s: %6.1f cm  %-8s   ", NAME[i], d, d <= OCCUPIED_MAX ? "OCCUPIED" : "free");
    delay(60); // let the first sensor's echo die out before the second one shouts
  }
  Serial.println();
  delay(400);
}
