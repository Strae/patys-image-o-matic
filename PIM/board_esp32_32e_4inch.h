// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

#pragma once

// ESP32-32E con display 4.0" ST7796S 320x480 (touch resistivo XPT2046 non usato),
// microSD su un bus SPI separato dal display, due core, nessuna PSRAM.
// Arduino IDE: scheda "ESP32 Dev Module", Partition Scheme "Huge APP (3MB No OTA/1MB SPIFFS)",
// Flash Size 4MB. La USB-C passa da un convertitore seriale: USB CDC On Boot non serve.
//
// ATTENZIONE: i pin qui sotto sono quelli indicati per questo modello di scheda, ma vanno
// confrontati con la tabella dei pin della wiki del produttore prima del primo upload.
// Se lo schermo resta nero o la microSD non viene trovata, il primo sospetto e qui.
#define BOARD_NAME "ESP32-32E 4.0\" ST7796 320x480"

// Display: bus HSPI (i pin MOSI/MISO/SCLK sono condivisi con il touch, che resta spento)
static constexpr int PIN_LCD_SCLK = 14;
static constexpr int PIN_LCD_MOSI = 13;
static constexpr int PIN_LCD_MISO = 12;
static constexpr int PIN_LCD_CS   = 15;
static constexpr int PIN_LCD_DC   = 2;
static constexpr int PIN_LCD_RST  = -1; // Il reset del pannello e collegato al reset della scheda
static constexpr int PIN_LCD_BL   = 27;
#define LCD_SPI_HOST HSPI
#define LCD_SPI_HZ 40000000 // Se compaiono righe sporche sullo schermo prova 27000000

// MicroSD: bus VSPI dedicato (e il bus predefinito dell'oggetto SPI), quindi frequenza alta
static constexpr int PIN_SD_SCLK = 18;
static constexpr int PIN_SD_MOSI = 23;
static constexpr int PIN_SD_MISO = 19;
static constexpr int PIN_SD_CS   = 5;
static constexpr uint32_t SD_SPI_HZ = 20000000; // Se la scheda non viene riconosciuta scendi a 10000000

// Touch XPT2046: va tenuto deselezionato, altrimenti disturba il bus del display
static constexpr int PIN_TOUCH_CS = 33;
// LED RGB della scheda (accesi con livello basso): si spengono all'avvio
static constexpr int PIN_LED_R = 22;
static constexpr int PIN_LED_G = 16;
static constexpr int PIN_LED_B = 17;

// Change LCD_ROTATION to 1 for landscape. Keep the native panel dimensions.
static constexpr uint16_t LCD_NATIVE_W = 320;
static constexpr uint16_t LCD_NATIVE_H = 480;
static constexpr uint8_t  LCD_ROTATION = 0;
static constexpr uint16_t SCREEN_W = LCD_ROTATION % 2 ? LCD_NATIVE_H : LCD_NATIVE_W;
static constexpr uint16_t SCREEN_H = LCD_ROTATION % 2 ? LCD_NATIVE_W : LCD_NATIVE_H;

static constexpr int UI_SCALE = 2;
static constexpr int IP_TEXT_SIZE = 3;

static inline Arduino_GFX *createDisplay(Arduino_DataBus *bus) {
  // ips = false: pannello TN. Se i colori risultano invertiti (nero <-> bianco) metti true.
  return new Arduino_ST7796(bus, PIN_LCD_RST, LCD_ROTATION, false, LCD_NATIVE_W, LCD_NATIVE_H);
}

static inline void boardEarlyInit() {
  pinMode(PIN_TOUCH_CS, OUTPUT);
  digitalWrite(PIN_TOUCH_CS, HIGH);
  for (int pin : {PIN_LED_R, PIN_LED_G, PIN_LED_B}) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, HIGH);
  }
}
