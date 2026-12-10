// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

#include <Arduino.h>
#include <SD.h>
#include <SPI.h>

// Waveshare ESP32-C6-LCD-1.3 onboard microSD SPI pins.
static constexpr int PIN_SD_CS = 4;
static constexpr int PIN_SPI_MISO = 5;
static constexpr int PIN_SPI_MOSI = 6;
static constexpr int PIN_SPI_SCLK = 7;

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("SDProbe: starting");

  SPI.begin(PIN_SPI_SCLK, PIN_SPI_MISO, PIN_SPI_MOSI);
  pinMode(PIN_SD_CS, OUTPUT);
  digitalWrite(PIN_SD_CS, HIGH);

  Serial.println("SDProbe: SD.begin at 4 MHz...");
  bool mounted = SD.begin(PIN_SD_CS, SPI, 4000000);
  Serial.printf("SDProbe: SD.begin = %s\n", mounted ? "OK" : "FAILED");
  if (!mounted) return;

  uint8_t type = SD.cardType();
  Serial.printf("SDProbe: cardType = %u\n", type);
  Serial.printf("SDProbe: capacity = %llu MB\n",
                static_cast<unsigned long long>(SD.cardSize() / (1024ULL * 1024ULL)));

  File root = SD.open("/");
  Serial.printf("SDProbe: open root = %s\n", root ? "OK" : "FAILED");
  if (root) root.close();
}

void loop() {
  delay(1000);
}
