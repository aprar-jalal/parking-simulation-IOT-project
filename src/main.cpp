// Smart University Parking System - ESP32 (Wokwi for VS Code + PlatformIO)
// Sensors (HC-SR04) + LEDs + RFID gate (MFRC522 + servo)
// MQTT -> local Mosquitto broker on the laptop
// Two builds (see platformio.ini):  env:real = the real ESP32,  env:esp32dev = Wokwi (-DWOKWI)
// ThingSpeak -> backup / history

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <SPI.h>
#include <MFRC522.h>
#include <ESP32Servo.h>

// ---------- Wi-Fi, broker address, ThingSpeak key ----------
// The real values are in src/secrets.h, which is NOT uploaded to GitHub.
#include "secrets.h"
#ifdef WOKWI
const char *WIFI_SSID = "Wokwi-GUEST";
const char *WIFI_PASS = "";
const char *MQTT_HOST = "host.wokwi.internal"; // the computer running Wokwi
#else
const char *WIFI_SSID = SECRET_WIFI_SSID; // the phone hotspot
const char *WIFI_PASS = SECRET_WIFI_PASS;
const char *MQTT_HOST = SECRET_MQTT_HOST; // the laptop's IP on that hotspot
#endif

// ---------- ThingSpeak (backup) ----------
const char *THINGSPEAK_API_KEY = SECRET_THINGSPEAK_KEY;
const unsigned long SEND_INTERVAL_MS = 20000;
unsigned long lastSendTime = 0;

// ---------- MQTT (local Mosquitto on the laptop) ----------
const int MQTT_PORT = 1883;
const char *TOPIC_BASE = "najah/parking/A";
const char *DEVICE_TOPIC = "najah/parking/A/device";
const char *GATE_TOPIC = "najah/parking/A/gate";
// the gate asks the server (Node-RED + database) before opening: who is this card, is that person already inside?
const char *REQUEST_TOPIC = "najah/parking/A/gate/request";
const char *DECISION_TOPIC = "najah/parking/A/gate/decision";
const unsigned long DECISION_TIMEOUT_MS = 3000; // no answer in 3 s -> decide locally

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

// ---------- RFID reader ----------
#define RFID_SS 4
#define RFID_SCK 16
#define RFID_MISO 17
#define RFID_MOSI 23
#define RFID_RST 27

MFRC522 rfid(RFID_SS, RFID_RST);

// Fallback list, only used when the server does not answer (Node-RED off)
const int NUM_ALLOWED = 3;
const char *ALLOWED_CARDS[NUM_ALLOWED] = {
    "01:02:03:04", // Wokwi's simulated card
    "10:6A:81:5C", // real card 1
    "0E:28:45:07", // real card 2
};

// ---------- Gate (servo) ----------
const int SERVO_PIN = 13;
const int GATE_CLOSED = 0;                    // arm down
const int GATE_OPEN = 90;                     // arm up
const unsigned long GATE_OPEN_TIME_MS = 5000; // stay open 5 seconds

Servo gateServo;
bool gateIsOpen = false;
unsigned long gateOpenedAt = 0;

String waitingUid = ""; // card we asked the server about
unsigned long askedAt = 0;

// ---------- Parking spots ----------
const int NUM_SPOTS = 2;
const char *SPOT_IDS[NUM_SPOTS] = {"P1", "P2"};
const int TRIG_PINS[NUM_SPOTS] = {19, 5};
const int ECHO_PINS[NUM_SPOTS] = {21, 18};
#ifdef WOKWI
const int RED_PINS[NUM_SPOTS] = {25, 32};
const int GREEN_PINS[NUM_SPOTS] = {26, 33};
#else
// real board: the LEDs' red and green legs ended up the other way round, so swap in code
const int RED_PINS[NUM_SPOTS] = {26, 33};
const int GREEN_PINS[NUM_SPOTS] = {25, 32};
#endif

#ifdef WOKWI
const float OCCUPIED_MAX = 100.0; // Wokwi: 100 cm or less = car
#else
const float OCCUPIED_MAX = 10.0; // real model: 10 cm or less = car (calibrate this!)
#endif
const unsigned long SENSOR_INTERVAL_MS = 1500; // read the spots every 1.5 s
unsigned long lastSensorRead = 0;

float lastDistance[NUM_SPOTS];
const char *lastStatus[NUM_SPOTS] = {"unknown", "unknown"};
const char *publishedStatus[NUM_SPOTS] = {"", ""};

// ================= Wi-Fi + MQTT =================
// Explain why the router said no (printed when Wi-Fi drops or refuses us)
void onWiFiEvent(WiFiEvent_t event, WiFiEventInfo_t info)
{
  if (event != ARDUINO_EVENT_WIFI_STA_DISCONNECTED)
    return;
  int r = info.wifi_sta_disconnected.reason;
  Serial.printf("\nWi-Fi refused/dropped, reason %d: ", r);
  if (r == 201)
    Serial.println("network name not found (wrong SSID, or it is 5 GHz only)");
  else if (r == 15 || r == 202 || r == 204 || r == 2)
    Serial.println("wrong password (or the router uses WPA3 only)");
  else if (r == 208 || r == 209 || r == 36)
    Serial.println("router thinks the ESP32 is still connected from before (PMF). Unplug the ESP32 for 2 minutes, or restart the router");
  else if (r == 210 || r == 211)
    Serial.println("router security not supported (set the router to WPA2-PSK / AES)");
  else if (r == 203 || r == 17 || r == 5)
    Serial.println("router refused the ESP32 (MAC filter, too many devices, or security mode)");
  else
    Serial.println("see the reason code list");
}

// List the 2.4 GHz networks the ESP32 can see, with their security type
void scanNetworks()
{
  Serial.println("Networks the ESP32 can see:");
  int n = WiFi.scanNetworks();
  for (int i = 0; i < n; i++)
  {
    Serial.printf("  %-24s  %4d dBm  ch %2d  security %d\n",
                  WiFi.SSID(i).c_str(), (int)WiFi.RSSI(i), (int)WiFi.channel(i), (int)WiFi.encryptionType(i));
  }
  WiFi.scanDelete();
}

// ---- Wi-Fi and MQTT never block the parking ----
// The sensors, LEDs and gate keep working while Wi-Fi or the broker is down
// (cards are then checked with the local list). We just retry in the background.
bool wifiWasConnected = false;
unsigned long lastWiFiTry = 0;
int wifiTries = 0;

void startWiFi()
{
  Serial.print("Connecting to Wi-Fi \"");
  Serial.print(WIFI_SSID);
  Serial.println("\" (the parking works meanwhile)");
#ifdef WOKWI
  WiFi.begin(WIFI_SSID, WIFI_PASS, 6); // Wokwi's Wi-Fi is on channel 6
#else
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  WiFi.setTxPower(WIFI_POWER_8_5dBm); // keep the radio's current bursts small (see setup)
#endif
  lastWiFiTry = millis();
  wifiTries++;
}

void keepWiFi()
{
  if (WiFi.status() == WL_CONNECTED)
  {
    if (!wifiWasConnected)
    {
      wifiWasConnected = true;
      wifiTries = 0;
      Serial.print("Wi-Fi connected! IP address: ");
      Serial.println(WiFi.localIP());
    }
    return;
  }
  if (wifiWasConnected)
  {
    wifiWasConnected = false;
    Serial.println("Wi-Fi LOST - parking keeps working offline, retrying...");
  }
  if (millis() - lastWiFiTry >= 30000) // try again every 30 s (gives the router time to forget us)
  {
    if (wifiTries == 1)
      scanNetworks(); // once, to show what the ESP32 sees
    WiFi.disconnect();
    startWiFi();
  }
}

unsigned long lastMqttTry = 0;

void keepMQTT()
{
  if (WiFi.status() != WL_CONNECTED || mqttClient.connected())
    return;
  if (lastMqttTry != 0 && millis() - lastMqttTry < 10000) // one try every 10 s
    return;
  lastMqttTry = millis();

  String clientId = "najah-parking-esp32-" + String(random(0xffff), HEX);
  Serial.print("Connecting to MQTT broker ");
  Serial.println(MQTT_HOST);
  if (mqttClient.connect(clientId.c_str(), DEVICE_TOPIC, 1, true, "offline"))
  {
    Serial.println("MQTT connected!");
    mqttClient.publish(DEVICE_TOPIC, "online", true);
    mqttClient.subscribe(DECISION_TOPIC); // answers from the server about cards
    for (int i = 0; i < NUM_SPOTS; i++)
    {
      publishedStatus[i] = ""; // resend all spots after reconnect
    }
    mqttClient.publish(GATE_TOPIC, gateIsOpen ? "{\"result\":\"opened\"}" : "{\"result\":\"closed\"}");
  }
  else
  {
    Serial.print("MQTT failed, state = ");
    Serial.print(mqttClient.state());
    Serial.println(" (is the broker running? firewall? right IP in secrets.h?) - retry in 10 s");
  }
}

bool publishSpot(int i, const char *status, float distance)
{
  String topic = String(TOPIC_BASE) + "/" + SPOT_IDS[i];
  // {"status":"occupied","distance":42.5}   (distance = null when there is no echo)
  String json = "{\"status\":\"" + String(status) + "\",\"distance\":";
  json += (distance < 0) ? "null" : String(distance, 1);
  json += "}";

  bool ok = mqttClient.publish(topic.c_str(), json.c_str(), true);
  Serial.print("MQTT publish ");
  Serial.print(topic);
  Serial.print(" = ");
  Serial.print(json);
  Serial.println(ok ? " (ok)" : " (FAILED)");
  return ok;
}

// ================= Sensors + LEDs =================
const float NO_ECHO = -1;       // the sensor answered, but nothing is in range
const float SENSOR_FAULT = -2;  // the sensor did not answer at all (unplugged or broken)

float readOnceCm(int trigPin, int echoPin)
{
  if (digitalRead(echoPin) == HIGH)
    return NO_ECHO; // still busy with the previous echo, so the sensor is alive

  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  // A working HC-SR04 always raises ECHO about 0.5 ms after the trigger, even when nothing is
  // in range. If ECHO never goes HIGH, the sensor is unplugged, has no power or is broken.
  unsigned long t0 = micros();
  while (digitalRead(echoPin) == LOW)
  {
    if (micros() - t0 > 10000)
      return SENSOR_FAULT;
  }
  // ECHO is HIGH: measure how long it stays HIGH
  unsigned long start = micros();
  while (digitalRead(echoPin) == HIGH)
  {
    if (micros() - start > 30000)
      return NO_ECHO;
  }
  return (micros() - start) * 0.0343 / 2;
}

// 3 readings, keep the middle one: one bad echo can't flip the LED
float readDistanceCm(int trigPin, int echoPin)
{
  float a = readOnceCm(trigPin, echoPin);
  delay(20);
  float b = readOnceCm(trigPin, echoPin);
  delay(20);
  float c = readOnceCm(trigPin, echoPin);
  return max(min(a, b), min(max(a, b), c));
}

const char *getStatus(float distance)
{
  if (distance == SENSOR_FAULT)
    return "unknown"; // broken sensor: never call the spot free
  if (distance < 0)
    return "free"; // no echo = nothing close under the sensor -> spot is free (green)
  if (distance <= OCCUPIED_MAX)
    return "occupied";
  return "free";
}

void setLed(int i, const char *status)
{
  bool occupied = strcmp(status, "occupied") == 0;
  bool isFree = strcmp(status, "free") == 0;
  digitalWrite(RED_PINS[i], occupied ? HIGH : LOW);
  digitalWrite(GREEN_PINS[i], isFree ? HIGH : LOW);
}

int countFreeSpots()
{
  int freeSpots = 0;
  for (int i = 0; i < NUM_SPOTS; i++)
  {
    if (strcmp(lastStatus[i], "free") == 0)
      freeSpots++;
  }
  return freeSpots;
}

void readSpots()
{
  for (int i = 0; i < NUM_SPOTS; i++)
  {
    float distance = readDistanceCm(TRIG_PINS[i], ECHO_PINS[i]);
    const char *status = getStatus(distance);
    setLed(i, status);

    lastDistance[i] = distance;
    lastStatus[i] = status;

    // Publish only when the status changes
    if (strcmp(status, publishedStatus[i]) != 0 && mqttClient.connected())
    {
      if (publishSpot(i, status, distance))
      {
        publishedStatus[i] = status;
      }
    }

    Serial.print(SPOT_IDS[i]);
    Serial.print(": ");
    Serial.print(distance);
    Serial.print(" cm -> ");
    Serial.println(status);

    delay(50);
  }
  Serial.print("Free spots: ");
  Serial.println(countFreeSpots());
  Serial.println("---");
}

// ================= RFID =================
String readCardUID()
{
  if (!rfid.PICC_IsNewCardPresent())
    return "";
  if (!rfid.PICC_ReadCardSerial())
    return "";

  String uid = "";
  for (byte i = 0; i < rfid.uid.size; i++)
  {
    if (rfid.uid.uidByte[i] < 0x10)
      uid += "0";
    uid += String(rfid.uid.uidByte[i], HEX);
    if (i < rfid.uid.size - 1)
      uid += ":";
  }
  uid.toUpperCase();
  rfid.PICC_HaltA();
  return uid;
}

bool isAllowed(String uid)
{
  for (int i = 0; i < NUM_ALLOWED; i++)
  {
    if (uid == ALLOWED_CARDS[i])
      return true;
  }
  return false;
}

// ================= Gate =================
// {"result":"opened","uid":"01:02:03:04"}   (no uid for "closed")
void publishGate(const char *result, String uid = "")
{
  String json = "{\"result\":\"" + String(result) + "\"";
  if (uid != "")
    json += ",\"uid\":\"" + uid + "\"";
  json += "}";
  mqttClient.publish(GATE_TOPIC, json.c_str());
  Serial.print("MQTT gate = ");
  Serial.println(json);
}
// Move the arm slowly (2 degrees every 15 ms). A sudden jump pulls a burst of
// current from USB that can reset the real board.
int gateAngle = GATE_CLOSED;
void moveGate(int target)
{
  int step = (target > gateAngle) ? 2 : -2;
  while (abs(target - gateAngle) > 2)
  {
    gateAngle += step;
    gateServo.write(gateAngle);
    delay(15);
  }
  gateAngle = target;
  gateServo.write(target);
}

void openGate(String uid)
{
  moveGate(GATE_OPEN);
  gateIsOpen = true;
  gateOpenedAt = millis();
  Serial.println("Gate OPEN");
  publishGate("opened", uid);
}

void closeGate()
{
  moveGate(GATE_CLOSED);
  gateIsOpen = false;
  Serial.println("Gate CLOSED");
  publishGate("closed");
}

// Old rules: allowed list + free spot. Only used when the server does not answer.
void decideLocally(String uid)
{
  Serial.println("No answer from the server - local decision");
  if (!isAllowed(uid))
  {
    Serial.println("Access denied - gate stays closed");
    publishGate("denied", uid);
    return;
  }
  if (countFreeSpots() > 0)
    openGate(uid);
  else
  {
    Serial.println("Parking is FULL - gate stays closed");
    publishGate("full", uid);
  }
}

// The server's answer: open / inside / full / denied
void applyDecision(String uid, String result)
{
  Serial.print("Server decision: ");
  Serial.println(result);
  if (result == "open")
  {
    if (countFreeSpots() > 0)
      openGate(uid);
    else
      publishGate("full", uid); // a spot was taken meanwhile
  }
  else if (result == "inside")
  {
    Serial.println("This card is already inside - gate stays closed");
    publishGate("inside", uid);
  }
  else if (result == "full")
  {
    Serial.println("Parking is FULL - gate stays closed");
    publishGate("full", uid);
  }
  else
  {
    Serial.println("Access denied - gate stays closed");
    publishGate("denied", uid);
  }
}

void handleCard(String uid)
{
  Serial.print("Card UID: ");
  Serial.println(uid);

  if (waitingUid != "")
  {
    Serial.println("Still waiting for the server - tap ignored");
    return;
  }
  if (!mqttClient.connected())
  {
    decideLocally(uid);
    return;
  }
  // ask the server: {"uid":"01:02:03:04","free":1}
  String json = "{\"uid\":\"" + uid + "\",\"free\":" + String(countFreeSpots()) + "}";
  mqttClient.publish(REQUEST_TOPIC, json.c_str());
  waitingUid = uid;
  askedAt = millis();
  Serial.print("Asked the server: ");
  Serial.println(json);
}

// Every MQTT message the ESP32 subscribed to arrives here
void onMqttMessage(char *topic, byte *payload, unsigned int length)
{
  if (String(topic) != DECISION_TOPIC || waitingUid == "")
    return;
  String msg = "";
  for (unsigned int i = 0; i < length; i++)
    msg += (char)payload[i];

  // {"uid":"01:02:03:04","result":"inside"}  -> only the answer for OUR card
  if (msg.indexOf("\"uid\":\"" + waitingUid + "\"") < 0)
    return;
  int r = msg.indexOf("\"result\":\"");
  if (r < 0)
    return;
  int start = r + 10;
  String result = msg.substring(start, msg.indexOf('"', start));

  String uid = waitingUid;
  waitingUid = "";
  applyDecision(uid, result);
}

// ================= ThingSpeak (backup) =================
int statusToNumber(const char *status)
{
  if (strcmp(status, "occupied") == 0)
    return 1;
  if (strcmp(status, "free") == 0)
    return 0;
  return -1;
}

void sendToThingSpeak()
{
  if (WiFi.status() != WL_CONNECTED)
  {
    Serial.println("ThingSpeak: no Wi-Fi, skipping");
    return;
  }

  String url = "http://api.thingspeak.com/update?api_key=";
  url += THINGSPEAK_API_KEY;
  url += "&field1=" + String(statusToNumber(lastStatus[0]));
  url += "&field2=" + String(statusToNumber(lastStatus[1]));
  url += "&field4=" + String(lastDistance[0]);
  url += "&field5=" + String(lastDistance[1]);

  HTTPClient http;
  http.begin(url);
  int httpCode = http.GET();
  String response = http.getString();
  http.end();

  Serial.print("ThingSpeak: HTTP ");
  Serial.print(httpCode);
  Serial.print(", entry ");
  Serial.println(response);
}

// ================= Setup + Loop =================
void setup()
{
  Serial.begin(115200);

  for (int i = 0; i < NUM_SPOTS; i++)
  {
    pinMode(TRIG_PINS[i], OUTPUT);
    pinMode(ECHO_PINS[i], INPUT_PULLDOWN); // a loose ECHO wire reads LOW, not random values
    pinMode(RED_PINS[i], OUTPUT);
    pinMode(GREEN_PINS[i], OUTPUT);
  }
  Serial.println("Parking sensors ready");

  SPI.begin(RFID_SCK, RFID_MISO, RFID_MOSI, RFID_SS);
  rfid.PCD_Init();
  rfid.PCD_SetAntennaGain(rfid.RxGain_max); // strongest antenna: reads cards from further away
  Serial.println("RFID reader ready");

  gateServo.attach(SERVO_PIN);
  gateServo.write(GATE_CLOSED);
  Serial.println("Gate ready (closed)");

  delay(500); // let the servo settle before the Wi-Fi radio starts (both pull current)
  WiFi.mode(WIFI_STA);
#ifndef WOKWI
  // Full Wi-Fi power pulls ~400 mA bursts. Over USB with the servo, sensors and RFID
  // on the same 5 V, that dips the voltage and resets the board ("Brownout").
  // Lower power is plenty for a router in the same house.
  WiFi.setTxPower(WIFI_POWER_8_5dBm);
#endif
  WiFi.onEvent(onWiFiEvent);
  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
  mqttClient.setCallback(onMqttMessage);
  mqttClient.setSocketTimeout(3);
  startWiFi(); // does not wait: loop() keeps the parking running
}

void loop()
{
  keepWiFi();
  keepMQTT();
  if (mqttClient.connected())
    mqttClient.loop();

  // 1) Read the spots every 1.5 s
  if (millis() - lastSensorRead >= SENSOR_INTERVAL_MS || lastSensorRead == 0)
  {
    lastSensorRead = millis();
    readSpots();
  }

  // 2) Check for a card on every pass
  String uid = readCardUID();
  if (uid != "")
  {
    handleCard(uid);
  }

  // 2b) The server did not answer in time -> decide with the local list
  if (waitingUid != "" && millis() - askedAt >= DECISION_TIMEOUT_MS)
  {
    String uid = waitingUid;
    waitingUid = "";
    decideLocally(uid);
  }

  // 3) Close the gate when its open time is over
  if (gateIsOpen && millis() - gateOpenedAt >= GATE_OPEN_TIME_MS)
  {
    closeGate();
  }

  // 4) Send to ThingSpeak every 20 s (backup / history)
  if (millis() - lastSendTime >= SEND_INTERVAL_MS || lastSendTime == 0)
  {
    sendToThingSpeak();
    lastSendTime = millis();
  }

  delay(10);
}
