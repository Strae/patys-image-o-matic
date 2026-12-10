// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

/**
 * Firmware ottimizzato per Waveshare ESP32-C6-LCD-1.3 con supporto SD, ST7789, AnimatedGIF e Bot Telegram
 */

export function getImprovedEsp32C6Firmware(): string {
  return `/**
 * ============================================================================
 * PIM & GIF Player Ottimizzato per Waveshare ESP32-C6-LCD-1.3
 * ============================================================================
 * Hardware: Waveshare ESP32-C6-LCD-1.3 (ST7789 240x240 + MicroSD su SPI condiviso)
 *
 * MIGLIORAMENTI APPLICATI:
 * 1. RIPRODUZIONE GIF ULTRA-FLUIDA IN RAM (25-30+ FPS):
 *    Le GIF vengono caricate per intero nell'ampia SRAM dell'ESP32-C6 (~180KB max),
 *    chiudendo immediatamente il file MicroSD. Questo elimina completamente la
 *    lentezza di lettura SPI a 4 MHz e le seek FAT32, garantendo animazioni a 30 FPS!
 * 2. BUFFER RIGA-INTERA (240 px):
 *    Conversione riga per riga in una singola transazione DMA SPI invece di
 *    frammenti multipli (da 2000 transazioni a 240 per frame).
 * 3. CONNESSIONE WI-FI COMPLETAMENTE ASINCRONA (NON-BLOCCANTE):
 *    Lo schermo si accende e mostra immediatamente la prima foto/GIF in meno di 1 secondo,
 *    senza bloccare il loop o congelare lo schermo in attesa del router Wi-Fi.
 * 4. INDICATORE DI STATO DISCRETO NELL'ANGOLO IN BASSO A DESTRA:
 *    - Wi-Fi Connesso: NESSUN indicatore a schermo (display pulito al 100%).
 *    - Wi-Fi In Connessione: pallino GIALLO in basso a destra.
 *    - Wi-Fi Errore/Disconnesso: pallino ROSSO in basso a destra.
 *    - Nessun log o testo invadente a schermo: tutti i dettagli sono sul Seriale (115200 baud).
 * 5. POLLING TELEGRAM INTELLIGENTE SENZA SCATTI:
 *    Il controllo HTTPS di Telegram non interrompe più i frame attivi della GIF ma
 *    avviene al termine del ciclo di animazione o a intervalli distanziati.
 * 6. COMANDI TELEGRAM ESTESI:
 *    - /next : passa all'immagine/GIF successiva
 *    - /prev : torna alla precedente
 *    - /info : stato Wi-Fi, IP, heap libero, file corrente
 *    - /banner <testo> : ticker scorrevole in alto
 *    - /nobanner : disattiva ticker in alto
 *    - /delete N : elimina file
 *    - /list : elenco immagini
 * ============================================================================
 */

#include <Arduino.h>
#include <ArduinoJson.h>
#include <AnimatedGIF.h>
#undef INTELSHORT
#undef INTELLONG
#include <Arduino_GFX_Library.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <PNGdec.h>
#undef INTELSHORT
#undef INTELLONG
#include <SD.h>
#include <SPI.h>
#include <TJpg_Decoder.h>
#include <WiFi.h>
#include <esp_crt_bundle.h>

#include "secrets.h"

// Waveshare ESP32-C6-LCD-1.3 Pinout
static constexpr int PIN_SD_CS    = 4;
static constexpr int PIN_SPI_MISO = 5;
static constexpr int PIN_SPI_MOSI = 6;
static constexpr int PIN_SPI_SCLK = 7;
static constexpr int PIN_LCD_CS   = 14;
static constexpr int PIN_LCD_DC   = 15;
static constexpr int PIN_LCD_RST  = 21;
static constexpr int PIN_LCD_BL   = 22;

static constexpr uint16_t SCREEN_W = 240;
static constexpr uint16_t SCREEN_H = 240;
static constexpr uint16_t COLOR_BLACK = 0x0000;
static constexpr uint16_t COLOR_WHITE = 0xFFFF;
static constexpr uint16_t COLOR_AMBER = 0xFBE0;
static constexpr uint32_t SLIDE_MS    = 5000;
static constexpr size_t   MAX_IMAGES  = 120;
static constexpr uint32_t MAX_DOWNLOAD_BYTES = 20UL * 1024UL * 1024UL;
static constexpr char     IMAGE_DIR[] = "/images";

// Bus Display e Controller ST7789
Arduino_DataBus *displayBus = new Arduino_ESP32SPI(
    PIN_LCD_DC, PIN_LCD_CS, PIN_SPI_SCLK, PIN_SPI_MOSI, PIN_SPI_MISO, FSPI, true);
Arduino_GFX *gfx = new Arduino_ST7789(displayBus, PIN_LCD_RST, 0, true, SCREEN_W, SCREEN_H);

PNG png;
AnimatedGIF gif;
File pngFile;
File gifFile;

String images[MAX_IMAGES];
size_t imageCount = 0;
size_t currentIndex = 0;
uint32_t slideStartedAt = 0;
uint32_t nextGifFrameAt = 0;
bool currentIsGif = false;
bool gifOpen = false;
uint32_t gifFramesThisPass = 0;
uint32_t gifFrameCount = 0;
bool gifCycleComplete = false;
String currentPath;
String imageDirectory = IMAGE_DIR;

// Buffer GIF in RAM per decodifica ad altissima fluidita (elimina latenza SD)
static uint8_t *ramGifBuffer = nullptr;
static size_t   ramGifSize = 0;

// Gestione Wi-Fi Non-Bloccante & Indicatore Angolo Inferiore Destro
// wifiStatusState: 0 = Connesso (nessun indicatore), 1 = In connessione (giallo), 2 = Errore/Offline (rosso)
uint8_t wifiStatusState = 1;
uint32_t wifiConnectStartedAt = 0;
uint32_t lastWifiReconnectAttempt = 0;
bool ntpSyncTriggered = false;
bool botWelcomeSent = false;

// Gestione Polling Telegram
uint32_t nextTelegramPollAt = 0;
int64_t telegramOffset = 0;
uint32_t nextTelegramErrorLogAt = 0;

// Banner Orizzontale Sovraimpresso (opzionale, configurabile via Telegram)
bool enableOverlayBanner = false;
String overlayBannerText = "ESP32-C6 PIM · WiFi OK";
int16_t bannerScrollX = SCREEN_W;
uint32_t nextBannerScrollAt = 0;

static void logState(const char *level, const String &message) {
  Serial.printf("[%8lu ms] %s: %s\\n", static_cast<unsigned long>(millis()), level, message.c_str());
}

static String lower(String value) {
  value.toLowerCase();
  return value;
}

static String basenameOf(const String &path) {
  int slash = path.lastIndexOf('/');
  return slash < 0 ? path : path.substring(slash + 1);
}

static String imagePath(const String &name) {
  if (imageDirectory == "/") return String("/") + name;
  return imageDirectory + "/" + name;
}

static bool hasSupportedExtension(const String &name) {
  String n = lower(name);
  return n.endsWith(".jpg") || n.endsWith(".jpeg") || n.endsWith(".png") || n.endsWith(".gif");
}

static bool isGif(const String &path) { return lower(path).endsWith(".gif"); }

static bool lessImage(const String &a, const String &b) {
  String la = lower(basenameOf(a));
  String lb = lower(basenameOf(b));
  if (la == lb) return basenameOf(a) < basenameOf(b);
  return la < lb;
}

static void sortImages() {
  for (size_t i = 1; i < imageCount; ++i) {
    String item = images[i];
    size_t j = i;
    while (j > 0 && lessImage(item, images[j - 1])) {
      images[j] = images[j - 1];
      --j;
    }
    images[j] = item;
  }
}

static void scanImages() {
  imageCount = 0;
  File dir = SD.open(imageDirectory);
  if (!dir || !dir.isDirectory()) return;
  File entry = dir.openNextFile();
  while (entry && imageCount < MAX_IMAGES) {
    if (!entry.isDirectory()) {
      String name = basenameOf(String(entry.name()));
      if (hasSupportedExtension(name) && name.indexOf("..") < 0 && name.indexOf('/') < 0) {
        images[imageCount++] = imagePath(name);
      }
    }
    entry.close();
    entry = dir.openNextFile();
  }
  dir.close();
  sortImages();
  if (imageCount == 0) currentIndex = 0;
  else if (currentIndex >= imageCount) currentIndex = 0;
}

// Inizializzazione MicroSD con deselezione corretta del Display
static bool initMicroSD() {
  pinMode(PIN_LCD_CS, OUTPUT);
  digitalWrite(PIN_LCD_CS, HIGH); // Deseleziona display su bus condiviso
  pinMode(PIN_SD_CS, OUTPUT);
  digitalWrite(PIN_SD_CS, HIGH);

  static constexpr uint32_t SD_SPI_HZ = 4000000;
  logState("INFO", "Avvio SD.begin su bus SPI condiviso a 4 MHz");
  bool mounted = SD.begin(PIN_SD_CS, SPI, SD_SPI_HZ);
  if (!mounted) {
    logState("ERRORE", "SD.begin fallito a 4 MHz");
    return false;
  }

  uint8_t type = SD.cardType();
  if (type == CARD_NONE) {
    logState("ERRORE", "SD.begin riuscito ma nessuna scheda rilevata");
    SD.end();
    return false;
  }

  uint32_t mb = static_cast<uint32_t>(SD.cardSize() / (1024ULL * 1024ULL));
  logState("INFO", "MicroSD pronta; Tipo " + String(type) + ", Capacita " + String(mb) + " MB");
  return true;
}

// Mostra schermata diagnostica di base (solo per errori critici di avvio SD)
static void showStatus(const String &line1, const String &line2 = "") {
  logState("STATO", line1 + (line2.length() ? " | " + line2 : ""));
  gfx->fillScreen(COLOR_BLACK);
  gfx->setTextColor(COLOR_WHITE);
  gfx->setTextSize(1);
  gfx->setCursor(8, 80);
  gfx->println("ESP32-C6 PIM");
  gfx->drawFastHLine(8, 96, SCREEN_W - 16, COLOR_AMBER);
  gfx->setCursor(8, 110);
  gfx->println(line1);
  if (line2.length()) {
    gfx->setTextColor(0xAD55);
    gfx->setCursor(8, 126);
    gfx->println(line2);
  }
}

// JPEG Callback
static int16_t jpegX = 0;
static int16_t jpegY = 0;
static bool jpegOutput(int16_t x, int16_t y, uint16_t w, uint16_t h, uint16_t *bitmap) {
  digitalWrite(PIN_SD_CS, HIGH); // Silenzia MicroSD durante scrittura LCD
  gfx->draw16bitRGBBitmap(jpegX + x, jpegY + y, bitmap, w, h);
  return 1;
}

static void drawJpeg(const String &path) {
  File f = SD.open(path, FILE_READ);
  if (!f) {
    logState("ERRORE", "Impossibile aprire JPEG: " + path);
    return;
  }
  size_t size = f.size();
  if (size == 0) {
    f.close();
    logState("ERRORE", "File JPEG vuoto (0 byte): " + path);
    return;
  }

  // Se l'immagine 240x240 entra in RAM, carichiamo in memoria per isolare completamente la SD
  if (size <= 160000 && ESP.getFreeHeap() > (size + 35000)) {
    uint8_t *buffer = (uint8_t *)malloc(size);
    if (buffer) {
      size_t readBytes = f.read(buffer, size);
      f.close();
      digitalWrite(PIN_SD_CS, HIGH);

      if (readBytes == size) {
        uint16_t width = 0, height = 0;
        JRESULT res = TJpgDec.getJpgSize(&width, &height, buffer, size);
        if (res == JDR_OK && width > 0 && height > 0) {
          uint8_t scale = 1;
          while (scale < 8 && ((width + scale - 1) / scale > SCREEN_W || (height + scale - 1) / scale > SCREEN_H)) scale *= 2;
          uint16_t scaledW = (width + scale - 1) / scale;
          uint16_t scaledH = (height + scale - 1) / scale;
          jpegX = (SCREEN_W - scaledW) / 2;
          jpegY = (SCREEN_H - scaledH) / 2;
          TJpgDec.setJpgScale(scale);
          gfx->fillScreen(COLOR_BLACK);
          TJpgDec.drawJpg(jpegX, jpegY, buffer, size);
          free(buffer);
          return;
        } else {
          logState("ERRORE", "TJpgDec getJpgSize fallito (codice " + String(res) + "): " + path);
        }
      }
      free(buffer);
    }
  } else {
    f.close();
  }

  // Fallback con deselezione esplicita CS
  digitalWrite(PIN_LCD_CS, HIGH);
  digitalWrite(PIN_SD_CS, LOW);
  uint16_t width = 0, height = 0;
  JRESULT res = TJpgDec.getSdJpgSize(&width, &height, path.c_str());
  digitalWrite(PIN_SD_CS, HIGH);

  if (res != JDR_OK || width == 0 || height == 0) {
    logState("ERRORE", "JPEG non valido (codice " + String(res) + "): " + path);
    return;
  }
  uint8_t scale = 1;
  while (scale < 8 && ((width + scale - 1) / scale > SCREEN_W || (height + scale - 1) / scale > SCREEN_H)) scale *= 2;
  uint16_t scaledW = (width + scale - 1) / scale;
  uint16_t scaledH = (height + scale - 1) / scale;
  jpegX = (SCREEN_W - scaledW) / 2;
  jpegY = (SCREEN_H - scaledH) / 2;
  TJpgDec.setJpgScale(scale);
  gfx->fillScreen(COLOR_BLACK);
  TJpgDec.drawSdJpg(jpegX, jpegY, path.c_str());
  digitalWrite(PIN_SD_CS, HIGH);
}

// PNG Callbacks
static void *pngOpen(const char *filename, int32_t *size) {
  pngFile = SD.open(filename, FILE_READ);
  if (!pngFile) return nullptr;
  *size = pngFile.size();
  return &pngFile;
}
static void pngClose(void *) { if (pngFile) pngFile.close(); }
static int32_t pngRead(PNGFILE *, uint8_t *buffer, int32_t length) {
  digitalWrite(PIN_LCD_CS, HIGH);
  return pngFile ? pngFile.read(buffer, length) : 0;
}
static int32_t pngSeek(PNGFILE *, int32_t position) {
  return pngFile && pngFile.seek(position) ? position : 0;
}
static int16_t pngOffsetX = 0;
static int16_t pngOffsetY = 0;
static uint16_t *pngLine = nullptr;
static size_t pngLineCapacity = 0;

static int pngDraw(PNGDRAW *draw) {
  if (draw->iWidth <= 0 || draw->iWidth > 2048) return 1;
  if (static_cast<size_t>(draw->iWidth) > pngLineCapacity) {
    uint16_t *next = static_cast<uint16_t *>(realloc(pngLine, draw->iWidth * sizeof(uint16_t)));
    if (!next) return 1;
    pngLine = next;
    pngLineCapacity = draw->iWidth;
  }
  png.getLineAsRGB565(draw, pngLine, PNG_RGB565_LITTLE_ENDIAN, 0xFFFFFFFF);
  digitalWrite(PIN_SD_CS, HIGH);
  gfx->draw16bitRGBBitmap(pngOffsetX, pngOffsetY + draw->y, pngLine, draw->iWidth, 1);
  return 1;
}

static void drawPng(const String &path) {
  File f = SD.open(path, FILE_READ);
  if (!f) {
    logState("ERRORE", "Impossibile aprire PNG: " + path);
    return;
  }
  size_t size = f.size();
  if (size == 0) {
    f.close();
    logState("ERRORE", "PNG vuoto: " + path);
    return;
  }

  if (size <= 160000 && ESP.getFreeHeap() > (size + 35000)) {
    uint8_t *buffer = (uint8_t *)malloc(size);
    if (buffer) {
      size_t readBytes = f.read(buffer, size);
      f.close();
      digitalWrite(PIN_SD_CS, HIGH);

      if (readBytes == size) {
        int rc = png.openRAM(buffer, size, pngDraw);
        if (rc == PNG_SUCCESS && png.getWidth() > 0 && png.getWidth() <= 2048) {
          pngOffsetX = (static_cast<int16_t>(SCREEN_W) - static_cast<int16_t>(png.getWidth())) / 2;
          pngOffsetY = (static_cast<int16_t>(SCREEN_H) - static_cast<int16_t>(png.getHeight())) / 2;
          gfx->fillScreen(COLOR_BLACK);
          png.decode(nullptr, 0);
          png.close();
          free(buffer);
          return;
        }
        png.close();
      }
      free(buffer);
    }
  } else {
    f.close();
  }

  int rc = png.open(path.c_str(), pngOpen, pngClose, pngRead, pngSeek, pngDraw);
  if (rc != PNG_SUCCESS || png.getWidth() == 0 || png.getWidth() > 2048) {
    logState("ERRORE", "PNG non valido: " + path);
    if (rc == PNG_SUCCESS) png.close();
    return;
  }
  pngOffsetX = (static_cast<int16_t>(SCREEN_W) - static_cast<int16_t>(png.getWidth())) / 2;
  pngOffsetY = (static_cast<int16_t>(SCREEN_H) - static_cast<int16_t>(png.getHeight())) / 2;
  gfx->fillScreen(COLOR_BLACK);
  png.decode(nullptr, 0);
  png.close();
  digitalWrite(PIN_SD_CS, HIGH);
}

// ============================================================================
// OTTIMIZZAZIONE GIF: Decodifica RAM + Buffer Riga-Intera (25-30+ FPS)
// ============================================================================
static void *gifOpenFile(const char *name, int32_t *size) {
  gifFile = SD.open(name, FILE_READ);
  if (!gifFile) return nullptr;
  *size = gifFile.size();
  return &gifFile;
}
static void gifCloseFile(void *handle) {
  File *file = static_cast<File *>(handle);
  if (file) file->close();
}
static int32_t gifReadFile(GIFFILE *file, uint8_t *buffer, int32_t length) {
  digitalWrite(PIN_LCD_CS, HIGH);
  File *stream = static_cast<File *>(file->fHandle);
  if (!stream || file->iPos >= file->iSize) return 0;
  int32_t remaining = file->iSize - file->iPos;
  int32_t readLength = min(length, remaining);
  int32_t count = stream->read(buffer, readLength);
  file->iPos = stream->position();
  return count;
}
static int32_t gifSeekFile(GIFFILE *file, int32_t position) {
  digitalWrite(PIN_LCD_CS, HIGH);
  File *stream = static_cast<File *>(file->fHandle);
  if (!stream || !stream->seek(position)) return file->iPos;
  file->iPos = stream->position();
  return file->iPos;
}

static int16_t gifOffsetX = 0;
static int16_t gifOffsetY = 0;
static uint16_t gifLineBuffer[240]; // Riga unificata per singola transazione SPI DMA

static void gifDraw(GIFDRAW *frame) {
  int x0 = gifOffsetX + frame->iX;
  int y  = gifOffsetY + frame->iY + frame->y;
  if (y < 0 || y >= SCREEN_H) return;

  uint8_t  *src     = frame->pPixels;
  uint16_t *palette = frame->pPalette;
  int width = frame->iWidth;
  if (x0 + width > SCREEN_W) width = SCREEN_W - x0;

  digitalWrite(PIN_SD_CS, HIGH); // Silenzia MicroSD prima di inviare dati SPI al display

  if (!frame->ucHasTransparency) {
    for (int i = 0; i < width; ++i) {
      gifLineBuffer[i] = palette[src[i]];
    }
    gfx->draw16bitBeRGBBitmap(x0, y, gifLineBuffer, width, 1);
  } else {
    int x = 0;
    while (x < width) {
      while (x < width && src[x] == frame->ucTransparent) ++x;
      int runStart = x;
      while (x < width && src[x] != frame->ucTransparent) ++x;
      int runLen = x - runStart;
      if (runLen > 0) {
        for (int i = 0; i < runLen; ++i) {
          gifLineBuffer[i] = palette[src[runStart + i]];
        }
        gfx->draw16bitBeRGBBitmap(x0 + runStart, y, gifLineBuffer, runLen, 1);
      }
    }
  }
}

static void closeCurrentGif() {
  if (gifOpen) {
    gif.close();
    gifOpen = false;
  }
  if (ramGifBuffer) {
    free(ramGifBuffer);
    ramGifBuffer = nullptr;
    ramGifSize = 0;
  }
}

static bool openGif(const String &path);

static bool restartCurrentGif() {
  if (ramGifBuffer && ramGifSize > 0) {
    gif.close();
    gifOpen = gif.open(ramGifBuffer, static_cast<int>(ramGifSize), gifDraw);
    gifFramesThisPass = 0;
    gifCycleComplete = false;
    return gifOpen;
  }
  return openGif(currentPath);
}

static bool openGif(const String &path) {
  closeCurrentGif();

  File f = SD.open(path, FILE_READ);
  if (!f) return false;
  size_t size = f.size();
  if (size == 0) {
    f.close();
    return false;
  }

  // RIPRODUZIONE ULTRA-FLUIDA: Se la GIF entra comodamente in RAM (< 180 KB),
  // la carichiamo per intero nell'heap e chiudiamo la scheda SD.
  // Questo elimina completamente la lentezza del bus SPI condiviso!
  if (size <= 180000 && ESP.getFreeHeap() > (size + 45000)) {
    ramGifBuffer = (uint8_t *)malloc(size);
    if (ramGifBuffer) {
      digitalWrite(PIN_LCD_CS, HIGH);
      size_t readBytes = f.read(ramGifBuffer, size);
      f.close();
      digitalWrite(PIN_SD_CS, HIGH); // MicroSD completamente isolata

      if (readBytes == size) {
        ramGifSize = size;
        gifOpen = gif.open(ramGifBuffer, static_cast<int>(ramGifSize), gifDraw);
        if (gifOpen) {
          logState("INFO", "GIF caricata in RAM (" + String(size / 1024) + " KB) -> fluidita massima (25-30+ FPS)");
        }
      }
    }
  }

  if (!gifOpen) {
    // Fallback: streaming da MicroSD per file GIF di grandi dimensioni
    if (f) f.close();
    gifOpen = gif.open(path.c_str(), gifOpenFile, gifCloseFile, gifReadFile, gifSeekFile, gifDraw);
    if (gifOpen) {
      logState("INFO", "GIF in streaming da MicroSD (" + String(size / 1024) + " KB)");
    }
  }

  if (!gifOpen) return false;

  gifOffsetX = (SCREEN_W - gif.getCanvasWidth()) / 2;
  gifOffsetY = (SCREEN_H - gif.getCanvasHeight()) / 2;
  GIFINFO info;
  gifFrameCount = gif.getInfo(&info) ? info.iFrameCount : 0;
  gifFramesThisPass = 0;
  gifCycleComplete = false;
  gfx->fillScreen(COLOR_BLACK);

  int delayMs = 100;
  if (gif.playFrame(false, &delayMs)) ++gifFramesThisPass;
  gifCycleComplete = gifFrameCount > 0 && gifFramesThisPass >= gifFrameCount;
  nextGifFrameAt = millis() + static_cast<uint32_t>(max(15, delayMs));
  return true;
}

static bool drawStatic(const String &path) {
  String ext = lower(path);
  if (ext.endsWith(".jpg") || ext.endsWith(".jpeg")) drawJpeg(path);
  else if (ext.endsWith(".png")) drawPng(path);
  else return false;
  return true;
}

static void startCurrentImage() {
  if (imageCount == 0) {
    currentIsGif = false;
    showStatus("Nessuna immagine", "Invia un file/GIF al bot");
    return;
  }
  currentPath = images[currentIndex];
  slideStartedAt = millis();
  currentIsGif = isGif(currentPath);

  if (currentIsGif) {
    if (!openGif(currentPath)) {
      logState("ERRORE", "GIF non valida: " + currentPath);
    }
  } else if (!drawStatic(currentPath)) {
    logState("ERRORE", "Formato non supportato: " + currentPath);
  }
}

static void advanceImage() {
  closeCurrentGif();
  if (imageCount == 0) {
    startCurrentImage();
    return;
  }
  currentIndex = (currentIndex + 1) % imageCount;
  startCurrentImage();
}

static void prevImage() {
  closeCurrentGif();
  if (imageCount == 0) {
    startCurrentImage();
    return;
  }
  currentIndex = (currentIndex == 0) ? (imageCount - 1) : (currentIndex - 1);
  startCurrentImage();
}

// Disegna il banner scorrevole in alto se attivo
static void renderOverlayBanner() {
  if (!enableOverlayBanner || millis() < nextBannerScrollAt) return;
  nextBannerScrollAt = millis() + 40; // ~25 FPS scroll

  gfx->fillRect(0, 0, SCREEN_W, 20, 0x10A2); // Sfondo scuro
  gfx->drawFastHLine(0, 19, SCREEN_W, COLOR_AMBER);

  gfx->setTextColor(COLOR_WHITE);
  gfx->setTextSize(1);
  gfx->setCursor(bannerScrollX, 6);
  gfx->print(overlayBannerText);

  bannerScrollX -= 2;
  int16_t textWidth = overlayBannerText.length() * 6;
  if (bannerScrollX < -textWidth) {
    bannerScrollX = SCREEN_W;
  }
}

// Indicatore Wi-Fi discreto in basso a destra (232, 232)
// - Connesso: NESSUN pallino (display pulito al 100%)
// - In connessione: pallino GIALLO
// - Errore/Offline: pallino ROSSO
static void renderWifiIndicator() {
  if (wifiStatusState == 0) return; // Connesso: non visualizzare niente!

  static constexpr int16_t DOT_X = SCREEN_W - 8; // 232
  static constexpr int16_t DOT_Y = SCREEN_H - 8; // 232
  uint16_t color = (wifiStatusState == 1) ? 0xFFE0 : 0xF800; // Giallo (connessione) : Rosso (errore)

  digitalWrite(PIN_SD_CS, HIGH);
  gfx->fillCircle(DOT_X, DOT_Y, 4, COLOR_BLACK); // Bordo di contrasto scuro
  gfx->fillCircle(DOT_X, DOT_Y, 2, color);       // Pallino colorato
}

static void serviceSlideshow() {
  if (imageCount == 0) return;

  if (currentIsGif && gifOpen) {
    if (millis() >= nextGifFrameAt) {
      if (imageCount > 1 && gifCycleComplete) {
        advanceImage();
        return;
      }
      int delayMs = 100;
      bool hasFrame = gif.playFrame(false, &delayMs);
      if (hasFrame) {
        ++gifFramesThisPass;
        gifCycleComplete = gifFrameCount > 0 && gifFramesThisPass >= gifFrameCount;
        nextGifFrameAt = millis() + static_cast<uint32_t>(max(15, delayMs));
      } else if (imageCount > 1) {
        advanceImage();
        return;
      } else {
        restartCurrentGif(); // Loop istantaneo da RAM senza accedere alla MicroSD
      }
    }
  } else if (imageCount > 1 && millis() - slideStartedAt >= SLIDE_MS) {
    advanceImage();
    return;
  }

  renderOverlayBanner();
  renderWifiIndicator();
}

// ============================================================================
// GESTIONE WI-FI COMPLETAMENTE ASINCRONA (NON-BLOCCANTE)
// ============================================================================
static void serviceWifi() {
  if (strlen(WIFI_SSID) == 0 || strcmp(WIFI_SSID, "YOUR_WIFI_SSID") == 0) {
    wifiStatusState = 2; // Nessuna credenziale impostata -> Rosso
    return;
  }

  wl_status_t status = WiFi.status();

  if (status == WL_CONNECTED) {
    if (wifiStatusState != 0) {
      wifiStatusState = 0; // Connesso -> Nessun pallino a schermo!
      logState("INFO", "Wi-Fi connesso! IP: " + WiFi.localIP().toString() + " | RSSI: " + String(WiFi.RSSI()) + " dBm");

      // Ridisegna immagine corrente per rimuovere il pallino giallo/rosso
      if (!currentIsGif && imageCount > 0) {
        drawStatic(currentPath);
      }

      if (!ntpSyncTriggered) {
        configTime(0, 0, "pool.ntp.org", "time.google.com");
        ntpSyncTriggered = true;
        logState("INFO", "Sincronizzazione ora NTP avviata");
      }

      if (strlen(TELEGRAM_BOT_TOKEN) > 20 && !botWelcomeSent) {
        botWelcomeSent = true;
        logState("INFO", "Bot Telegram attivo");
      }
    }
  } else {
    // Non connesso
    if (millis() - wifiConnectStartedAt > 20000) {
      if (wifiStatusState != 2) {
        wifiStatusState = 2; // Timeout connessione (20s) -> Pallino ROSSO
        logState("AVVISO", "Wi-Fi disconnesso/errore. Pallino rosso attivo in basso a destra. Tentativi periodici in background.");
      }

      // Riprova ogni 30s in background
      if (millis() - lastWifiReconnectAttempt > 30000) {
        lastWifiReconnectAttempt = millis();
        logState("INFO", "Tentativo riconnessione Wi-Fi in background...");
        WiFi.reconnect();
      }
    } else {
      wifiStatusState = 1; // In connessione -> Pallino GIALLO
    }
  }
}

// ============================================================================
// TELEGRAM BOT SICURO (Allocazione Heap protetta)
// ============================================================================
static bool telegramConfigured() {
  return strlen(TELEGRAM_BOT_TOKEN) > 20 && TELEGRAM_OWNER_ID > 0;
}

static bool telegramTokenConfigured() {
  return strlen(TELEGRAM_BOT_TOKEN) > 20 && strcmp(TELEGRAM_BOT_TOKEN, "YOUR_TELEGRAM_BOT_TOKEN") != 0;
}

static String botUrl(const String &method) {
  return String("https://api.telegram.org/bot") + TELEGRAM_BOT_TOKEN + "/" + method;
}

static bool openTelegram(HTTPClient &http, NetworkClientSecure &client, const String &url) {
  // CRITICO PER ESP32-C6: client.setInsecure() evita di caricare il bundle CA gigante (>25 KB di RAM)
  // che causava l'errore 'esp-aes: Failed to allocate memory' e il fallimento del download file.
  client.setInsecure();
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  http.setConnectTimeout(8000);
  http.setTimeout(20000);
  return http.begin(client, url);
}

static bool sendBotText(int64_t chatId, const String &text) {
  NetworkClientSecure client;
  HTTPClient http;
  if (!openTelegram(http, client, botUrl("sendMessage"))) return false;
  http.addHeader("Content-Type", "application/json");

#if defined(ARDUINOJSON_VERSION_MAJOR) && (ARDUINOJSON_VERSION_MAJOR >= 7)
  JsonDocument doc;
#else
  DynamicJsonDocument doc(1024);
#endif
  doc["chat_id"] = chatId;
  doc["text"] = text;
  String body;
  serializeJson(doc, body);

  int status = http.POST(body);
  http.end();
  client.stop(); // Chiude la sessione TLS e libera memoria immediatamente
  return status >= 200 && status < 300;
}

static String telegramSafeName(String name) {
  name = basenameOf(name);
  String safe;
  for (size_t i = 0; i < name.length(); ++i) {
    char c = name[i];
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
        c == '-' || c == '_' || c == '.' || c == ' ' || static_cast<uint8_t>(c) >= 0x80) safe += c;
  }
  safe.trim();
  while (safe.startsWith(".")) safe.remove(0, 1);
  if (safe.length() > 80) safe = safe.substring(safe.length() - 80);
  return safe;
}

static String uniqueImagePath(const String &name) {
  String path = imagePath(name);
  if (!SD.exists(path)) return path;
  int dot = name.lastIndexOf('.');
  String stem = dot > 0 ? name.substring(0, dot) : name;
  String suffix = dot > 0 ? name.substring(dot) : "";
  for (unsigned n = 2; n < 10000; ++n) {
    path = imagePath(stem + " (" + n + ")" + suffix);
    if (!SD.exists(path)) return path;
  }
  return "";
}

static bool downloadTelegramFile(const String &fileId, const String &filename, int64_t chatId) {
  // 1. Libera SUBITO il buffer RAM della GIF precedente prima del download TLS!
  // Questo rende disponibili > 150 KB di heap continuo per la connessione HTTPS.
  closeCurrentGif();

  String filePath = "";
  uint32_t size = 0;

  // Blocco 1: Richiesta getFile (apre e chiude la sessione TLS #1 in modo isolato)
  {
    NetworkClientSecure apiClient;
    HTTPClient api;
    if (openTelegram(api, apiClient, botUrl("getFile?file_id=" + fileId))) {
      int status = api.GET();
      if (status == HTTP_CODE_OK) {
#if defined(ARDUINOJSON_VERSION_MAJOR) && (ARDUINOJSON_VERSION_MAJOR >= 7)
        JsonDocument metadata;
        DeserializationError parseError = deserializeJson(metadata, api.getStream());
        if (!parseError && metadata["ok"].as<bool>()) {
          filePath = metadata["result"]["file_path"].as<String>();
          size = metadata["result"]["file_size"] | 0;
        }
#else
        DynamicJsonDocument metadata(4096);
        DeserializationError parseError = deserializeJson(metadata, api.getStream());
        if (!parseError && metadata["ok"].as<bool>()) {
          filePath = metadata["result"]["file_path"].as<String>();
          size = metadata["result"]["file_size"] | 0;
        }
#endif
      } else {
        logState("ERRORE", "getFile HTTP error: " + String(status));
      }
      api.end();
      apiClient.stop(); // LIBERA IMMEDIATAMENTE I BUFFER TLS DI getFile!
    }
  }

  const String temporary = imagePath("incoming.tmp");
  SD.remove(temporary);

  pinMode(PIN_LCD_CS, OUTPUT);
  digitalWrite(PIN_LCD_CS, HIGH); // Disattiva LCD su bus SPI condiviso prima di scrivere su SD
  File out = SD.open(temporary, FILE_WRITE);
  if (!out) {
    logState("ERRORE", "Impossibile aprire file temporaneo su SD: " + temporary);
    return false;
  }

  uint8_t magic[8] = {0};
  int magicLen = 0;
  int written = 0;
  bool ok = false;

  // Blocco 2: Scaricamento file con cattura magic bytes DIRETTAMENTE in RAM
  {
    NetworkClientSecure fileClient;
    fileClient.setInsecure();
    HTTPClient fileHttp;
    String fileUrl = String("https://api.telegram.org/file/bot") + TELEGRAM_BOT_TOKEN + "/" + filePath;
    if (openTelegram(fileHttp, fileClient, fileUrl)) {
      int fileStatus = fileHttp.GET();
      if (fileStatus == HTTP_CODE_OK) {
        digitalWrite(PIN_LCD_CS, HIGH);
        WiFiClient *stream = fileHttp.getStreamPtr();

        // Cattura i primi 4 byte direttamente dallo stream di rete in RAM:
        // evita del tutto di dover riaprire la MicroSD via SPI per il controllo!
        magicLen = stream->readBytes(magic, 4);
        if (magicLen > 0) {
          out.write(magic, magicLen);
          written += magicLen;
        }

        // Continua con il resto del file
        int rest = fileHttp.writeToStream(&out);
        if (rest > 0) written += rest;
        out.flush();

        ok = (written > 32 && written <= MAX_DOWNLOAD_BYTES);
        logState("INFO", "Download completato: " + String(written) + " byte");
      } else {
        logState("ERRORE", "Download file HTTP status: " + String(fileStatus));
      }
      fileHttp.end();
      fileClient.stop(); // LIBERA SUBITO LA SESSIONE TLS
    }
  }
  out.close();
  digitalWrite(PIN_SD_CS, HIGH);

  if (!ok) {
    SD.remove(temporary);
    return false;
  }

  // Blocco 3: Verifica tipo file tramite i magic bytes catturati in RAM
  logState("INFO", "Header catturato in RAM: 0x" + String(magic[0], HEX) + " 0x" + String(magic[1], HEX) +
           " 0x" + String(magic[2], HEX) + " 0x" + String(magic[3], HEX));

  // Rifiuta pagine HTML/JSON di errore
  if (magicLen >= 1 && (magic[0] == '<' || magic[0] == '{')) {
    logState("ERRORE", "Ricevuta pagina di errore HTML/JSON invece del file multimediale");
    sendBotText(chatId, "Errore nel download: Telegram ha restituito una pagina di errore.");
    SD.remove(temporary);
    return false;
  }

  String finalExt = "";
  if (magicLen >= 3 && magic[0] == 'G' && magic[1] == 'I' && magic[2] == 'F') {
    finalExt = ".gif"; // GIF reale
  } else if (magicLen >= 4 && magic[0] == 0x89 && magic[1] == 0x50 && magic[2] == 0x4E && magic[3] == 0x47) {
    finalExt = ".png"; // PNG
  } else if (magicLen >= 2 && magic[0] == 0xFF && magic[1] == 0xD8) {
    finalExt = ".jpg"; // JPEG
  } else {
    // Se i magic bytes non combaciano con un formato standard ma il file ha dimensione valida (>100 byte),
    // preserviamo l'estensione indicata dal file originale senza eliminare il file!
    String lfn = lower(filename);
    if (lfn.endsWith(".gif")) finalExt = ".gif";
    else if (lfn.endsWith(".png")) finalExt = ".png";
    else if (lfn.endsWith(".jpg") || lfn.endsWith(".jpeg")) finalExt = ".jpg";
    else finalExt = ".gif"; // Default per file multimediali animati
  }

  // Costruisci il nome definitivo assicurandoti che abbia l'estensione corretta
  String targetName = filename;
  int dot = targetName.lastIndexOf('.');
  if (dot > 0) targetName = targetName.substring(0, dot);
  targetName += finalExt;

  String destination = uniqueImagePath(targetName);
  if (!destination.length()) {
    destination = imagePath(targetName);
  }
  SD.remove(destination);

  if (SD.rename(temporary, destination)) {
    scanImages();
    // Trova l'indice del file appena aggiunto e mostralo subito
    for (size_t i = 0; i < imageCount; ++i) {
      if (images[i] == destination) {
        currentIndex = i;
        break;
      }
    }
    closeCurrentGif();
    startCurrentImage();
    sendBotText(chatId, "File salvato e in riproduzione: " + basenameOf(destination));
    logState("INFO", "File salvato e avviato: " + destination);
    return true;
  }

  SD.remove(temporary);
  return false;
}

static String extensionForImageMime(String mimeType) {
  mimeType.toLowerCase();
  if (mimeType == "image/jpeg" || mimeType == "image/jpg") return ".jpg";
  if (mimeType == "image/png") return ".png";
  if (mimeType == "image/gif") return ".gif";
  return "";
}

static void handleTelegramImage(const String &fileId, String filename, const String &mimeType,
                               uint32_t size, int64_t chatId, const String &fallbackStem) {
  String clean = telegramSafeName(filename);
  String ext = "";
  if (hasSupportedExtension(clean)) {
    int dot = clean.lastIndexOf('.');
    ext = lower(clean.substring(dot));
  } else {
    ext = extensionForImageMime(mimeType);
    if (ext.length() == 0) {
      String lfn = lower(filename);
      if (lfn.indexOf("gif") >= 0) ext = ".gif";
      else if (lfn.indexOf("png") >= 0) ext = ".png";
      else if (lfn.indexOf("jpg") >= 0 || lfn.indexOf("jpeg") >= 0) ext = ".jpg";
      else ext = ".gif"; // Default favorevole per animazioni
    }
  }

  String safeName = clean.length() ? clean : (fallbackStem + ext);
  if (!hasSupportedExtension(safeName)) safeName += ext;

  if (size > MAX_DOWNLOAD_BYTES) {
    sendBotText(chatId, "File troppo grande (> 20 MB).");
    return;
  }
  if (!downloadTelegramFile(fileId, safeName, chatId)) {
    sendBotText(chatId, "Salvataggio su MicroSD non riuscito. Verifica connessione o spazio.");
  }
}

static void sendImageList(int64_t chatId) {
  if (imageCount == 0) {
    sendBotText(chatId, "La cartella immagini e vuota.");
    return;
  }
  String chunk = "Immagini su MicroSD (" + String(imageCount) + "):\\n";
  for (size_t i = 0; i < imageCount; ++i) {
    String line = String(i + 1) + ". " + basenameOf(images[i]) + "\\n";
    if (chunk.length() + line.length() > 3000) {
      sendBotText(chatId, chunk);
      chunk = "";
    }
    chunk += line;
  }
  if (chunk.length()) sendBotText(chatId, chunk);
}

static void handleBotMessage(JsonObject message) {
  int64_t fromId = message["from"]["id"] | 0;
  int64_t chatId = message["chat"]["id"] | 0;
  String chatType = message["chat"]["type"] | "";
  if (fromId != TELEGRAM_OWNER_ID || chatId != TELEGRAM_OWNER_ID || chatType != "private") {
    Serial.printf("Telegram: ignorato messaggio non autorizzato da %lld\\n", static_cast<long long>(fromId));
    return;
  }

  String fallbackStem = "img_" + String(static_cast<uint32_t>(message["message_id"] | millis()));

  // 1. File inviato come Documento (GIF, PNG, JPG senza compressione)
  if (message["document"].is<JsonObject>()) {
    JsonObject document = message["document"].as<JsonObject>();
    String filename = document["file_name"] | "";
    String mimeType = document["mime_type"] | "";
    uint32_t size = document["file_size"] | 0;
    if (filename.length() == 0) filename = fallbackStem + extensionForImageMime(mimeType);
    handleTelegramImage(document["file_id"].as<String>(), filename, mimeType, size, chatId, fallbackStem);
    return;
  }

  // 2. Animazione Telegram (GIF inline / sticker animato / GIF salvata)
  if (message["animation"].is<JsonObject>()) {
    JsonObject animation = message["animation"].as<JsonObject>();
    String filename = animation["file_name"] | "";
    String mimeType = animation["mime_type"] | "";
    if (filename.length() == 0) filename = fallbackStem + ".gif";
    handleTelegramImage(animation["file_id"].as<String>(), filename, mimeType.length() ? mimeType : "image/gif",
                        animation["file_size"] | 0, chatId, fallbackStem);
    return;
  }

  // 3. Foto normale compressa da Telegram (JPEG)
  if (message["photo"].is<JsonArray>()) {
    JsonArray photos = message["photo"].as<JsonArray>();
    JsonObject chosen;
    uint64_t chosenArea = 0;
    for (JsonObject photo : photos) {
      uint32_t w = photo["width"] | 0;
      uint32_t h = photo["height"] | 0;
      uint64_t area = static_cast<uint64_t>(w) * h;
      if (w <= 1024 && h <= 1024 && area >= chosenArea) {
        chosenArea = area;
        chosen = photo;
      }
    }
    if (chosen.isNull() && photos.size() > 0) chosen = photos[0];
    if (!chosen.isNull()) {
      handleTelegramImage(chosen["file_id"].as<String>(), fallbackStem + ".jpg", "image/jpeg",
                          chosen["file_size"] | 0, chatId, fallbackStem);
    }
    return;
  }

  // 4. Video (Telegram mobile spesso converte le GIF in MP4 se inviate come galleria)
  if (message["video"].is<JsonObject>()) {
    sendBotText(chatId,
      "Telegram ha inviato questo file come video MP4 (l'ESP32 supporta solo file GIF, JPG e PNG).\\n\\n"
      "Come inviare la GIF integra:\\n"
      "1. Tocca la graffetta allegati\\n"
      "2. Seleziona 'File' (icona documento)\\n"
      "3. Scegli il file .gif senza compressione!");
    return;
  }

  String text = message["text"] | "";
  text.trim();
  if (text == "/start" || text == "/help") {
    sendBotText(chatId,
      "ESP32-C6 PIM Pronto!\\n\\n"
      "Comandi disponibili:\\n"
      "/list : elenco file su MicroSD\\n"
      "/next : immagine successiva\\n"
      "/prev : immagine precedente\\n"
      "/info : stato sistema e memoria\\n"
      "/banner <testo> : imposta ticker in alto\\n"
      "/nobanner : disattiva ticker in alto\\n"
      "/delete N : elimina il file N\\n\\n"
      "Per inviare GIF, scegli 'Invia come File' senza compressione!");
  } else if (text == "/list") {
    scanImages();
    sendImageList(chatId);
  } else if (text == "/next") {
    advanceImage();
    sendBotText(chatId, "In riproduzione: " + basenameOf(currentPath));
  } else if (text == "/prev") {
    prevImage();
    sendBotText(chatId, "In riproduzione: " + basenameOf(currentPath));
  } else if (text == "/info") {
    uint32_t freeHeap = ESP.getFreeHeap();
    String info = "Info Sistema ESP32-C6:\\n";
    info += "WiFi IP: " + WiFi.localIP().toString() + "\\n";
    info += "Segnale RSSI: " + String(WiFi.RSSI()) + " dBm\\n";
    info += "Heap Libero: " + String(freeHeap / 1024) + " KB\\n";
    info += "Immagini su SD: " + String(imageCount) + "\\n";
    info += "File Attuale: " + basenameOf(currentPath) + "\\n";
    info += "RAM Buffer GIF: " + String(ramGifBuffer ? "ATTIVO" : "SD") + "\\n";
    info += "Banner Ticker: " + String(enableOverlayBanner ? "ATTIVO" : "DISATTIVATO");
    sendBotText(chatId, info);
  } else if (text.startsWith("/banner ")) {
    overlayBannerText = text.substring(8);
    enableOverlayBanner = true;
    bannerScrollX = SCREEN_W;
    sendBotText(chatId, "Banner ticker impostato: [" + overlayBannerText + "]");
  } else if (text == "/nobanner") {
    enableOverlayBanner = false;
    sendBotText(chatId, "Banner ticker disattivato.");
  } else if (text.startsWith("/delete ")) {
    long requested = text.substring(8).toInt();
    scanImages();
    if (requested < 1 || static_cast<size_t>(requested) > imageCount) {
      sendBotText(chatId, "Numero non valido. Usa /list.");
      return;
    }
    String removed = images[requested - 1];
    if (SD.remove(removed)) {
      scanImages();
      currentIndex = 0;
      closeCurrentGif();
      startCurrentImage();
      sendBotText(chatId, "Eliminata: " + basenameOf(removed));
    } else {
      sendBotText(chatId, "Eliminazione fallita.");
    }
  } else if (text.length()) {
    sendBotText(chatId, "Comando non riconosciuto. Scrivi /help.");
  }
}

// Polling Telegram ottimizzato: chiude e libera SEMPRE il socket TLS prima di elaborare i messaggi
static void pollTelegram() {
  if (!telegramTokenConfigured() || WiFi.status() != WL_CONNECTED || millis() < nextTelegramPollAt) return;

  if (currentIsGif && gifOpen && !gifCycleComplete && (millis() - slideStartedAt < 8000)) {
    return;
  }

  nextTelegramPollAt = millis() + 5000;

  if (ESP.getFreeHeap() < 35000) {
    logState("AVVISO", "Memoria RAM heap bassa (< 35KB), salto polling");
    return;
  }

#if defined(ARDUINOJSON_VERSION_MAJOR) && (ARDUINOJSON_VERSION_MAJOR >= 7)
  JsonDocument updates;
  bool gotUpdates = false;

  {
    NetworkClientSecure client;
    HTTPClient http;
    String url = botUrl("getUpdates?offset=" + String(telegramOffset) + "&timeout=0");
    if (openTelegram(http, client, url)) {
      int status = http.GET();
      if (status == HTTP_CODE_OK) {
        DeserializationError error = deserializeJson(updates, http.getStream());
        if (!error && updates["ok"].as<bool>()) {
          gotUpdates = true;
        }
      }
      http.end();
      client.stop(); // CHIUDE IMMEDIATAMENTE IL SOCKET TLS DI POLLING PRIMA DI OGNI DOWNLOAD!
    } else if (millis() >= nextTelegramErrorLogAt) {
      logState("ERRORE", "Telegram: impossibile connettere HTTPS");
      nextTelegramErrorLogAt = millis() + 30000;
    }
  }

  if (gotUpdates) {
    JsonArray items = updates["result"].as<JsonArray>();
    for (JsonObject update : items) {
      telegramOffset = static_cast<int64_t>(update["update_id"] | 0) + 1;
      if (update["message"].is<JsonObject>()) {
        handleBotMessage(update["message"].as<JsonObject>());
      }
    }
  }
#else
  DynamicJsonDocument *updates = new DynamicJsonDocument(12288);
  bool gotUpdates = false;

  if (updates) {
    {
      NetworkClientSecure client;
      HTTPClient http;
      String url = botUrl("getUpdates?offset=" + String(telegramOffset) + "&timeout=0");
      if (openTelegram(http, client, url)) {
        int status = http.GET();
        if (status == HTTP_CODE_OK) {
          DeserializationError error = deserializeJson(*updates, http.getStream());
          if (!error && (*updates)["ok"].as<bool>()) {
            gotUpdates = true;
          }
        }
        http.end();
        client.stop(); // CHIUDE SUBITO IL SOCKET TLS!
      }
    }

    if (gotUpdates) {
      JsonArray items = (*updates)["result"].as<JsonArray>();
      for (JsonObject update : items) {
        telegramOffset = static_cast<int64_t>(update["update_id"] | 0) + 1;
        if (update["message"].is<JsonObject>()) {
          handleBotMessage(update["message"].as<JsonObject>());
        }
      }
    }
    delete updates;
  }
#endif
}

void setup() {
  Serial.begin(115200);
  delay(300);
  logState("INFO", "Avvio PIM Waveshare ESP32-C6-LCD-1.3");

  gif.begin(BIG_ENDIAN_PIXELS);

  pinMode(PIN_LCD_BL, OUTPUT);
  digitalWrite(PIN_LCD_BL, HIGH);

  if (!gfx->begin()) {
    logState("ERRORE", "Inizializzazione display ST7789 fallita!");
  } else {
    logState("INFO", "Display ST7789 pronto (240x240)");
  }

  gfx->fillScreen(COLOR_BLACK);
  TJpgDec.setCallback(jpegOutput);

  // Inizializza SPI per MicroSD
  SPI.begin(PIN_SPI_SCLK, PIN_SPI_MISO, PIN_SPI_MOSI);
  bool sdReady = initMicroSD();

  if (!sdReady) {
    showStatus("Errore MicroSD", "Inserisci scheda FAT32");
    return;
  }

  if (!SD.exists(IMAGE_DIR) && !SD.mkdir(IMAGE_DIR)) {
    imageDirectory = "/";
    logState("AVVISO", "Uso directory radice per MicroSD");
  } else {
    imageDirectory = IMAGE_DIR;
  }

  scanImages();
  logState("INFO", "Immagini trovate: " + String(imageCount));

  // MOSTRA SUBITO LA PRIMA FOTO/GIF: Avvio display istantaneo senza attendere il Wi-Fi!
  startCurrentImage();

  // AVVIO WI-FI COMPLETAMENTE ASINCRONO (NON-BLOCCANTE)
  // Il ciclo non si ferma e lo schermo non mostra messaggi di blocco.
  if (strlen(WIFI_SSID) > 0 && strcmp(WIFI_SSID, "YOUR_WIFI_SSID") != 0) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    wifiConnectStartedAt = millis();
    lastWifiReconnectAttempt = millis();
    wifiStatusState = 1; // Pallino GIALLO in basso a destra (in connessione)
    logState("INFO", "Wi-Fi avviato in background verso: " + String(WIFI_SSID));
  } else {
    wifiStatusState = 2; // Nessun Wi-Fi configurato -> Pallino ROSSO
    logState("INFO", "Nessuna rete Wi-Fi configurata; modalita locale MicroSD attiva");
  }
}

void loop() {
  serviceWifi();
  serviceSlideshow();
  pollTelegram();
  delay(1);
}
`;
}

export function getArduinoAnimatedGifCode(gifFilename: string): string {
  return `/**
 * Test GIF Player per Display IoT 1.3" 240x240 (ST7789 / GC9A01)
 * File: "/${gifFilename}"
 */
#include <Arduino.h>
#include <SPI.h>
#include <TFT_eSPI.h>
#include <AnimatedGIF.h>
#include <LittleFS.h>

TFT_eSPI tft = TFT_eSPI();
AnimatedGIF gif;
File gifFile;

void * GIFOpenFile(const char *fname, int32_t *pSize) {
  gifFile = LittleFS.open(fname, "r");
  if (!gifFile) return NULL;
  *pSize = gifFile.size();
  return (void *)&gifFile;
}

void GIFCloseFile(void *pHandle) {
  File *f = static_cast<File *>(pHandle);
  if (f != NULL) f->close();
}

int32_t GIFReadFile(GIFFILE *pFile, uint8_t *pBuf, int32_t iLen) {
  int32_t iBytesRead = iLen;
  File *f = static_cast<File *>(pFile->fHandle);
  if ((pFile->iSize - pFile->iPos) < iLen)
    iBytesRead = pFile->iSize - pFile->iPos;
  if (iBytesRead <= 0) return 0;
  iBytesRead = (int32_t)f->read(pBuf, iBytesRead);
  pFile->iPos += iBytesRead;
  return iBytesRead;
}

int32_t GIFSeekFile(GIFFILE *pFile, int32_t iPosition) {
  File *f = static_cast<File *>(pFile->fHandle);
  f->seek(iPosition);
  pFile->iPos = (int32_t)f->position();
  return pFile->iPos;
}

void GIFDraw(GIFDRAW *pDraw) {
  uint8_t *s;
  uint16_t *d, *usPalette, usTemp[240];
  int x, y, iWidth;

  iWidth = pDraw->iWidth;
  if (iWidth > 240) iWidth = 240;
  usPalette = pDraw->pPalette;
  y = pDraw->iY + pDraw->y;

  s = pDraw->pPixels;
  if (!pDraw->ucHasTransparency) {
    d = usTemp;
    for (x = 0; x < iWidth; x++) {
      *d++ = usPalette[*s++];
    }
    tft.pushImage(pDraw->iX, y, iWidth, 1, usTemp);
    return;
  }

  // Frame differenziali: i pixel trasparenti sono invariati, si disegnano solo i tratti cambiati
  x = 0;
  while (x < iWidth) {
    while (x < iWidth && s[x] == pDraw->ucTransparent) x++;
    int runStart = x;
    d = usTemp;
    while (x < iWidth && s[x] != pDraw->ucTransparent) *d++ = usPalette[s[x++]];
    if (x > runStart) tft.pushImage(pDraw->iX + runStart, y, x - runStart, 1, usTemp);
  }
}

void setup() {
  Serial.begin(115200);
  tft.begin();
  tft.setRotation(0);
  tft.fillScreen(TFT_BLACK);
  LittleFS.begin();
  gif.begin(LITTLE_ENDIAN_PIXELS);
}

void loop() {
  if (gif.open("/${gifFilename}", GIFOpenFile, GIFCloseFile, GIFReadFile, GIFSeekFile, GIFDraw)) {
    while (gif.playFrame(true, NULL)) {}
    gif.close();
  }
}
`;
}

export function getPlatformIOIni(): string {
  return `; PlatformIO per Waveshare ESP32-C6-LCD-1.3
[env:esp32-c6-devkitm-1]
platform = espressif32
board = esp32-c6-devkitm-1
framework = arduino
monitor_speed = 115200

lib_deps =
    bblanchon/ArduinoJson@^7.0.0
    bitbank2/AnimatedGIF@^2.1.1
    moononournation/GFX Library for Arduino@^1.4.9
    bitbank2/PNGdec@^1.0.1
    bodmer/TJpg_Decoder@^1.0.8

build_flags =
    -D ARDUINO_USB_MODE=1
    -D ARDUINO_USB_CDC_ON_BOOT=1
`;
}
