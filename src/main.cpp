// Smart University Parking System - ESP32 (Wokwi for VS Code + PlatformIO)
// Sensors (HC-SR04) + LEDs + RFID gate (MFRC522 + servo)
// MQTT -> local Mosquitto broker on the laptop (host.wokwi.internal)
// ThingSpeak -> backup / history

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <SPI.h>
#include <MFRC522.h>
#include <ESP32Servo.h>

// ---------- Wi-Fi ----------
const char *WIFI_SSID = "Wokwi-GUEST";
const char *WIFI_PASS = "";

// ---------- ThingSpeak (backup) ----------
const char *THINGSPEAK_API_KEY = "WR92VEX7EDWYAD1W";
const unsigned long SEND_INTERVAL_MS = 20000;
unsigned long lastSendTime = 0;

// ---------- MQTT (local Mosquitto on the laptop) ----------
// host.wokwi.internal = the computer running Wokwi for VS Code
const char *MQTT_HOST = "host.wokwi.internal";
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
const int NUM_ALLOWED = 1;
const char *ALLOWED_CARDS[NUM_ALLOWED] = {"01:02:03:04"};

// ---------- Gate (servo) ----------
const int SERVO_PIN = 13;
const int GATE_CLOSED = 0;                    // arm down
const int GATE_OPEN = 90;                     // arm up
const unsigned long GATE_OPEN_TIME_MS = 3000; // stay open 3 seconds

Servo gateServo;
bool gateIsOpen = false;
unsigned long gateOpenedAt = 0;

String waitingUid = "";     // card we asked the server about
unsigned long askedAt = 0;

// ---------- Parking spots ----------
const int NUM_SPOTS = 2;
const char *SPOT_IDS[NUM_SPOTS] = {"P1", "P2"};
const int TRIG_PINS[NUM_SPOTS] = {19, 5};
const int ECHO_PINS[NUM_SPOTS] = {21, 18};
const int RED_PINS[NUM_SPOTS] = {25, 32};
const int GREEN_PINS[NUM_SPOTS] = {26, 33};

const float OCCUPIED_MAX = 100.0;              // 100 cm or less = car
const unsigned long SENSOR_INTERVAL_MS = 1500; // read the spots every 1.5 s
unsigned long lastSensorRead = 0;

float lastDistance[NUM_SPOTS];
const char *lastStatus[NUM_SPOTS] = {"unknown", "unknown"};
const char *publishedStatus[NUM_SPOTS] = {"", ""};

// ================= Wi-Fi + MQTT =================
void connectWiFi()
{
  Serial.print("Connecting to Wi-Fi");
  WiFi.begin(WIFI_SSID, WIFI_PASS, 6);
  while (WiFi.status() != WL_CONNECTED)
  {
    delay(250);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("Connected! IP address: ");
  Serial.println(WiFi.localIP());
}

void connectMQTT()
{
  while (!mqttClient.connected())
  {
    String clientId = "najah-parking-esp32-" + String(random(0xffff), HEX);
    Serial.print("Connecting to MQTT broker ");
    Serial.print(MQTT_HOST);
    Serial.print(" as ");
    Serial.println(clientId);

    if (mqttClient.connect(clientId.c_str(), DEVICE_TOPIC, 1, true, "offline"))
    {
      Serial.println("MQTT connected!");
      mqttClient.publish(DEVICE_TOPIC, "online", true);
      mqttClient.subscribe(DECISION_TOPIC); // answers from the server about cards
      for (int i = 0; i < NUM_SPOTS; i++)
      {
        publishedStatus[i] = ""; // resend all spots after reconnect
      }
    }
    else
    {
      Serial.print("MQTT failed, state = ");
      Serial.print(mqttClient.state());
      Serial.println(". Retrying in 2 seconds");
      delay(2000);
    }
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
float readDistanceCm(int trigPin, int echoPin)
{
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  unsigned long duration = pulseIn(echoPin, HIGH, 30000);
  if (duration == 0)
  {
    return -1; // no echo
  }
  return duration * 0.0343 / 2;
}

const char *getStatus(float distance)
{
  if (distance < 0)
    return "unknown";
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
void openGate(String uid)
{
  gateServo.write(GATE_OPEN);
  gateIsOpen = true;
  gateOpenedAt = millis();
  Serial.println("Gate OPEN");
  publishGate("opened", uid);
}

void closeGate()
{
  gateServo.write(GATE_CLOSED);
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
    pinMode(ECHO_PINS[i], INPUT);
    pinMode(RED_PINS[i], OUTPUT);
    pinMode(GREEN_PINS[i], OUTPUT);
  }
  Serial.println("Parking sensors ready");

  SPI.begin(RFID_SCK, RFID_MISO, RFID_MOSI, RFID_SS);
  rfid.PCD_Init();
  Serial.println("RFID reader ready");

  gateServo.attach(SERVO_PIN);
  gateServo.write(GATE_CLOSED);
  Serial.println("Gate ready (closed)");

  connectWiFi();
  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
  mqttClient.setCallback(onMqttMessage);
  connectMQTT();
  publishGate("closed");
}

void loop()
{
  if (WiFi.status() != WL_CONNECTED)
  {
    connectWiFi();
  }
  if (!mqttClient.connected())
  {
    connectMQTT();
  }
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

  // 3) Close the gate 3 s after it opened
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
