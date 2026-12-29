// Test 1: the ESP32 board alone (nothing connected except the USB cable)
// Checks: upload works, Serial Monitor works, chip info, Wi-Fi radio (scan), on-board LED.
#include <Arduino.h>
#include <WiFi.h>

const int LED = 2; // small blue LED on most ESP32 DevKit boards

void setup()
{
  Serial.begin(115200);
  delay(1000);
  pinMode(LED, OUTPUT);

  Serial.println();
  Serial.println("=== Test 1: ESP32 board ===");
  Serial.printf("Chip:  %s rev %d, %d cores, %d MHz\n", ESP.getChipModel(), ESP.getChipRevision(),
                ESP.getChipCores(), ESP.getCpuFreqMHz());
  Serial.printf("Flash: %d MB\n", ESP.getFlashChipSize() / (1024 * 1024));
  Serial.printf("MAC:   %s\n", WiFi.macAddress().c_str());

  // Wi-Fi radio test: list the networks the ESP32 can see (2.4 GHz only)
  WiFi.mode(WIFI_STA);
  Serial.println("Scanning Wi-Fi networks...");
  int n = WiFi.scanNetworks();
  if (n == 0)
    Serial.println("  no networks found!");
  for (int i = 0; i < n; i++)
    Serial.printf("  %2d. %-32s %4d dBm  channel %d\n", i + 1, WiFi.SSID(i).c_str(), WiFi.RSSI(i), WiFi.channel(i));
  Serial.println("Now the blue LED should blink every second.");
}

void loop()
{
  digitalWrite(LED, HIGH);
  Serial.println("LED on");
  delay(1000);
  digitalWrite(LED, LOW);
  Serial.println("LED off");
  delay(1000);
}
