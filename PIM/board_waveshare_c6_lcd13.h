// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

#pragma once

// Waveshare ESP32-C6-LCD-1.3: ST7789 240x240, microSD sullo stesso bus SPI del display,
// un solo core, nessuna PSRAM.
// Arduino IDE: scheda "ESP32C6 Dev Module", USB CDC On Boot "Enabled",
// Partition Scheme "Huge APP".
#define BOARD_NAME "Waveshare ESP32-C6-LCD-1.3"

// Display (bus SPI condiviso con la microSD)
static constexpr int PIN_LCD_SCLK = 7;
static constexpr int PIN_LCD_MOSI = 6;
static constexpr int PIN_LCD_MISO = 5;
static constexpr int PIN_LCD_CS   = 14;
static constexpr int PIN_LCD_DC   = 15;
static constexpr int PIN_LCD_RST  = 21;
static constexpr int PIN_LCD_BL   = 22;
#define LCD_SPI_HOST FSPI
#define LCD_SPI_HZ GFX_NOT_DEFINED // Frequenza predefinita di Arduino_GFX

// MicroSD: stessi pin SPI del display, quindi frequenza prudente
static constexpr int PIN_SD_SCLK = PIN_LCD_SCLK;
static constexpr int PIN_SD_MOSI = PIN_LCD_MOSI;
static constexpr int PIN_SD_MISO = PIN_LCD_MISO;
static constexpr int PIN_SD_CS   = 4;
static constexpr uint32_t SD_SPI_HZ = 4000000;

// Schermo: dimensioni native del pannello, rotazione (0 = come costruito) e
// dimensioni dopo la rotazione
static constexpr uint16_t LCD_NATIVE_W = 240;
static constexpr uint16_t LCD_NATIVE_H = 240;
static constexpr uint8_t  LCD_ROTATION = 0;
static constexpr uint16_t SCREEN_W = LCD_ROTATION % 2 ? LCD_NATIVE_H : LCD_NATIVE_W;
static constexpr uint16_t SCREEN_H = LCD_ROTATION % 2 ? LCD_NATIVE_W : LCD_NATIVE_H;

// Dimensione dei testi di servizio (1 = carattere 6x8 px) e del testo con l'indirizzo IP
static constexpr int UI_SCALE = 1;
static constexpr int IP_TEXT_SIZE = 2;

static inline Arduino_GFX *createDisplay(Arduino_DataBus *bus) {
  // ips = true: questo pannello richiede l'inversione dei colori
  return new Arduino_ST7789(bus, PIN_LCD_RST, LCD_ROTATION, true, LCD_NATIVE_W, LCD_NATIVE_H);
}

// Chiamata all'avvio, prima di inizializzare display e microSD
static inline void boardEarlyInit() {}
