// Test 7: the MFRC522 RFID reader (the card reader at the gate)
// Wiring (reader pin -> ESP32):
//   3.3V -> 3V3   (NEVER 5V, it burns the reader)
//   GND  -> GND
//   SDA  -> G4
//   SCK  -> G16
//   MOSI -> G23   (the REAL G23 on the RIGHT side, next to GND at the top)
//   MISO -> G17
//   RST  -> G27
//   IRQ  -> not connected
// It checks the reader is there, then prints the UID of every card you hold near it.
#include <Arduino.h>
#include <SPI.h>
#include <MFRC522.h>

#define RFID_SS 4
#define RFID_SCK 16
#define RFID_MISO 17
#define RFID_MOSI 23
#define RFID_RST 27

MFRC522 rfid(RFID_SS, RFID_RST);
unsigned long lastCheck = 0;

// Ask the chip for its version. A real reader answers 0x91 or 0x92 (clones: 0x88, 0xB2...).
// 0x00 or 0xFF means nobody answered: a wiring problem.
bool readerOK()
{
  byte v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  return !(v == 0x00 || v == 0xFF);
}

void setup()
{
  Serial.begin(115200);
  delay(1000);
  Serial.println();
  Serial.println("=== Test 7: RFID reader ===");

  SPI.begin(RFID_SCK, RFID_MISO, RFID_MOSI, RFID_SS);
  rfid.PCD_Init();
  rfid.PCD_SetAntennaGain(rfid.RxGain_max); // strongest antenna: reads cards from further away
  delay(50);

  byte v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  Serial.printf("Reader version: 0x%02X  ", v);
  if (v == 0x00 || v == 0xFF)
    Serial.println("<-- NOT FOUND. Check 3.3V, GND, SDA(G4), SCK(G16), MOSI(G23), MISO(G17), RST(G27)");
  else
    Serial.println("OK, reader found");

  Serial.println("Hold a card or key tag on the reader...");
}

void loop()
{
  // every 5 s: is the reader still answering? (a loose wire shows up here)
  if (millis() - lastCheck > 5000)
  {
    lastCheck = millis();
    if (!readerOK())
    {
      Serial.println("!! Reader not answering - check the wires. Trying to restart it...");
      rfid.PCD_Init();
    }
  }

  if (!rfid.PICC_IsNewCardPresent())
    return;
  if (!rfid.PICC_ReadCardSerial())
    return;

  // UID in the same format the real project uses: "A1:B2:C3:D4"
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

  Serial.print("Card UID: ");
  Serial.print(uid);
  Serial.print("   type: ");
  Serial.println(rfid.PICC_GetTypeName(rfid.PICC_GetType(rfid.uid.sak)));

  rfid.PICC_HaltA(); // stop talking to this card
  delay(1000);       // so one tap doesn't print 10 times
}
