// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

/**
 * ============================================================================
 * PIM & GIF Player
 * ============================================================================
 * Schede supportate (scelte automaticamente dalla scheda selezionata nell'IDE;
 * pin, driver e dimensioni sono nei file board_*.h):
 * - Waveshare ESP32-C6-LCD-1.3 (ST7789 240x240 + MicroSD su SPI condiviso)
 * - ESP32-32E con display 4" (ST7796S 320x480 + MicroSD su bus separato)
 *
 * Comportamento:
 * - Mostra a rotazione tutte le immagini (JPG, PNG, GIF) della cartella /images
 *   della MicroSD (o della radice se /images non esiste), in ordine alfabetico.
 * - GIF: si passa alla successiva solo al termine dell'animazione (fine
 *   dell'ultimo frame, rispettandone il delay).
 * - JPG/PNG: si passa alla successiva dopo 10 secondi.
 * - Se c'e una sola immagine resta fissa (una GIF singola gira in loop).
 * - Nessun effetto di transizione.
 *
 * Le GIF che stanno nella RAM libera vengono caricate in memoria per una
 * riproduzione fluida; quelle piu grandi sono lette in streaming dalla MicroSD.
 * I frame con pixel trasparenti (GIF ottimizzate con frame differenziali)
 * ridisegnano solo i pixel cambiati.
 *
 * Wi-Fi e pagina web (attive se il Wi-Fi e configurato in secrets.h):
 * - Wi-Fi e server web girano in task FreeRTOS separati a priorita minima: la rete
 *   non blocca mai lo slideshow;
 * - la pagina web (Studio dalla MicroSD, /upload, /carousel) carica, elenca ed elimina
 *   le immagini e controlla la riproduzione.
 * Display e MicroSD possono condividere il bus SPI: ogni accesso (e ogni modifica allo
 * stato dello slideshow) avviene con busMutex preso, da qualunque task.
 * ============================================================================
 */

#include <Arduino.h>
#include <new>
#include <AnimatedGIF.h>
#undef INTELSHORT
#undef INTELLONG
#include <Arduino_GFX_Library.h>
#include <PNGdec.h>
#undef INTELSHORT
#undef INTELLONG
#include <SD.h>
#include <SPI.h>
#include <TJpg_Decoder.h>
#include <ArduinoJson.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <WebServer.h>
#include <WiFi.h>

#include "board.h"
#include "secrets.h"
#include "web_carousel.h"
#include "web_ui.h"

// Password opzionale (utente "pim") per la pagina web, in secrets.h:
//   #define WEB_UI_PASSWORD "una_password"
// Se manca o e vuota, chiunque sia sulla stessa rete Wi-Fi puo usare la pagina.

// Pin, dimensioni dello schermo e driver: vedi board.h
static constexpr uint16_t COLOR_BLACK = 0x0000;
static constexpr uint16_t COLOR_WHITE = 0xFFFF;
static constexpr uint16_t COLOR_AMBER = 0xFBE0;
static constexpr uint32_t SLIDE_MS    = 10000; // Durata immagini statiche
static constexpr size_t   MAX_IMAGES  = 120;
static constexpr char     IMAGE_DIR[] = "/images";

// GIF in RAM: dimensione massima e heap che deve restare libero dopo l'allocazione.
// Con il Wi-Fi attivo si lascia spazio al server web.
static constexpr size_t   MAX_RAM_GIF_BYTES = 300000;
static constexpr size_t   RAM_GIF_HEAP_RESERVE = 16000;
static constexpr size_t   WEB_HEAP_RESERVE = 20000;
static constexpr int      MIN_FRAME_DELAY_MS = 20;

// Rete
static constexpr uint32_t WIFI_RECONNECT_MS = 30000;
static constexpr uint32_t MAX_UPLOAD_BYTES = 20UL * 1024UL * 1024UL;     // Limite di un file caricato

// Pagina web
static constexpr char     WEB_HOSTNAME[] = "patys-image-o-matic";                // http://patys-image-o-matic.local
static constexpr size_t   WEB_UPLOAD_CHUNK = 4096;                      // Blocchi di lettura/scrittura su MicroSD
static constexpr char     WEB_ROOT[] = "/www";                          // Studio (npm run pack:sd)on the microSD card

// Bus e controller del display (il driver dipende dalla scheda)
Arduino_DataBus *displayBus = new Arduino_ESP32SPI(
    PIN_LCD_DC, PIN_LCD_CS, PIN_LCD_SCLK, PIN_LCD_MOSI, PIN_LCD_MISO, LCD_SPI_HOST, true);
Arduino_GFX *gfx = createDisplay(displayBus);

// Il decoder PNG contiene lo stato zlib (circa 46 KB in un blocco unico). Non sta nella RAM
// statica (sulla ESP32 classica e limitata a ~124 KB) e non si puo allocare nei costruttori
// globali, perche prima dello scheduler il core non ha ancora liberato la memoria Bluetooth
// e lo heap e troppo piccolo (crash in vTaskStartScheduler). Ma una volta attivo il Wi-Fi il
// blocco libero piu grande scende sotto i 46 KB: per questo si alloca una volta sola in
// setup(), prima di avviare la rete, e non si libera piu.
static PNG *pngDecoder = nullptr;

static bool ensurePngDecoder() {
  if (!pngDecoder) pngDecoder = new (std::nothrow) PNG();
  return pngDecoder != nullptr;
}

AnimatedGIF gif;
File pngFile;
File gifFile;

String images[MAX_IMAGES];
size_t imageCount = 0;
size_t currentIndex = 0;
uint32_t slideStartedAt = 0;
String currentPath;
String imageDirectory = IMAGE_DIR;

// Stato riproduzione GIF
bool currentIsGif = false;
bool gifOpen = false;
bool gifLastFrameShown = false; // L'ultimo frame e a schermo: a fine delay il ciclo e completo
uint32_t gifFramesThisPass = 0;
uint32_t nextGifFrameAt = 0;
uint32_t gifPassStartedAt = 0;  // Inizio del ciclo corrente (per il log della durata)
uint32_t gifPassNominalMs = 0;  // Somma dei delay dei frame: durata prevista dalla GIF

// Buffer GIF in RAM per decodifica ad altissima fluidita (elimina latenza SD)
static uint8_t *ramGifBuffer = nullptr;
static size_t   ramGifSize = 0;

// Bus SPI condiviso (display + MicroSD) e stato dello slideshow
static SemaphoreHandle_t busMutex = nullptr;
static bool wifiEnabled = false;

// Schermata con l'indirizzo della pagina web: richiesta dal task di rete a ogni connessione
// Wi-Fi, disegnata e rimossa dal loop (che e l'unico a gestire lo schermo)
static constexpr uint32_t IP_NOTICE_MS = 5000;
static volatile bool ipNoticePending = false;
static bool ipNoticeActive = false;
static uint32_t ipNoticeEndsAt = 0;

// Controlli di riproduzione (pagina /carousel): pausa e velocita 50 / 100 / 200 %.
// Si modificano con il bus preso, come il resto dello stato dello slideshow.
static bool slideshowPaused = false;
static int speedPercent = 100;

// Luminosita del backlight (5-100%), PWM LEDC; il valore e salvato in NVS (poche decine di byte)
static constexpr int BL_PWM_HZ = 5000;
static constexpr int BL_PWM_BITS = 8;
static constexpr int BL_MIN_PERCENT = 5; // sotto questa soglia lo schermo sembrerebbe spento
static int brightnessPercent = 100;

static void applyBrightness() {
  uint32_t duty = (static_cast<uint32_t>(brightnessPercent) * ((1u << BL_PWM_BITS) - 1)) / 100;
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(PIN_LCD_BL, duty);
#else
  ledcWrite(0, duty);
#endif
}

static void initBacklight() {
  Preferences prefs;
  if (prefs.begin("frame", true)) {
    brightnessPercent = constrain(static_cast<int>(prefs.getUChar("bright", 100)), BL_MIN_PERCENT, 100);
    prefs.end();
  }
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(PIN_LCD_BL, BL_PWM_HZ, BL_PWM_BITS);
#else
  ledcSetup(0, BL_PWM_HZ, BL_PWM_BITS);
  ledcAttachPin(PIN_LCD_BL, 0);
#endif
  applyBrightness();
}
static uint32_t scaledMs(uint32_t ms) { return ms * 100 / static_cast<uint32_t>(speedPercent); }

class BusLock {
 public:
  BusLock() { xSemaphoreTakeRecursive(busMutex, portMAX_DELAY); }
  ~BusLock() { xSemaphoreGiveRecursive(busMutex); }
  BusLock(const BusLock &) = delete;
  BusLock &operator=(const BusLock &) = delete;
};

static void logState(const char *level, const String &message) {
  Serial.printf("[%8lu ms] %s: %s\n", static_cast<unsigned long>(millis()), level, message.c_str());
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
      // Salta file nascosti/di sistema (es. "._foto.jpg" creati da macOS)
      if (hasSupportedExtension(name) && !name.startsWith(".")) {
        images[imageCount++] = imagePath(name);
      }
    }
    entry.close();
    entry = dir.openNextFile();
  }
  dir.close();
  sortImages();
  if (currentIndex >= imageCount) currentIndex = 0;
}

// Inizializzazione MicroSD con deselezione corretta del Display
static bool initMicroSD() {
  pinMode(PIN_LCD_CS, OUTPUT);
  digitalWrite(PIN_LCD_CS, HIGH); // Deseleziona display su bus condiviso
  pinMode(PIN_SD_CS, OUTPUT);
  digitalWrite(PIN_SD_CS, HIGH);

  logState("INFO", "Starting SD.begin at " + String(SD_SPI_HZ / 1000000) + " MHz");
  bool mounted = SD.begin(PIN_SD_CS, SPI, SD_SPI_HZ);
  if (!mounted) {
    logState("ERROR", "SD.begin failed at " + String(SD_SPI_HZ / 1000000) + " MHz");
    return false;
  }

  uint8_t type = SD.cardType();
  if (type == CARD_NONE) {
    logState("ERROR", "SD.begin succeeded but detected no card");
    SD.end();
    return false;
  }

  uint32_t mb = static_cast<uint32_t>(SD.cardSize() / (1024ULL * 1024ULL));
  logState("INFO", "microSD ready. Type " + String(type) + ", capacity " + String(mb) + " MB");
  return true;
}

// Mostra schermata diagnostica di base (errori di avvio SD o cartella vuota)
static void showStatus(const String &line1, const String &line2 = "") {
  logState("STATUS", line1 + (line2.length() ? " | " + line2 : ""));
  const int s = UI_SCALE;
  const int mid = SCREEN_H / 2;
  gfx->fillScreen(COLOR_BLACK);
  gfx->setTextColor(COLOR_WHITE);
  gfx->setTextSize(s);
  gfx->setCursor(8 * s, mid - 40 * s);
  gfx->println("PIM");
  gfx->drawFastHLine(8 * s, mid - 24 * s, SCREEN_W - 16 * s, COLOR_AMBER);
  gfx->setCursor(8 * s, mid - 10 * s);
  gfx->println(line1);
  if (line2.length()) {
    gfx->setTextColor(0xAD55);
    gfx->setCursor(8 * s, mid + 6 * s);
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
    logState("ERROR", "Could not open JPEG: " + path);
    return;
  }
  size_t size = f.size();
  if (size == 0) {
    f.close();
    logState("ERROR", "Empty JPEG file: " + path);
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
          logState("ERROR", "TJpgDec getJpgSize failed (code " + String(res) + "): " + path);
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
    logState("ERROR", "Invalid JPEG (code " + String(res) + "): " + path);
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
  pngDecoder->getLineAsRGB565(draw, pngLine, PNG_RGB565_LITTLE_ENDIAN, 0xFFFFFFFF);
  digitalWrite(PIN_SD_CS, HIGH);
  gfx->draw16bitRGBBitmap(pngOffsetX, pngOffsetY + draw->y, pngLine, draw->iWidth, 1);
  return 1;
}

static void drawPng(const String &path) {
  if (!ensurePngDecoder()) {
    logState("ERROR", "Insufficient memory to decode PNG (largest block " +
             String(ESP.getMaxAllocHeap() / 1024) + " KB): " + path);
    return;
  }
  PNG &png = *pngDecoder;
  File f = SD.open(path, FILE_READ);
  if (!f) {
    logState("ERROR", "Could not open PNG: " + path);
    return;
  }
  size_t size = f.size();
  if (size == 0) {
    f.close();
    logState("ERROR", "Empty PNG: " + path);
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
    logState("ERROR", "Invalid PNG: " + path);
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
// GIF: decodifica da RAM (o streaming da MicroSD) + buffer riga intera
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
static uint16_t gifLineBuffer[SCREEN_W]; // Riga unificata per singola transazione SPI DMA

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
    // Pixel trasparenti = invariati rispetto al frame precedente: si disegnano solo i tratti cambiati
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

// Carica la GIF in RAM se c'e spazio, altrimenti la apre in streaming dalla MicroSD
static bool openGif(const String &path) {
  closeCurrentGif();

  File f = SD.open(path, FILE_READ);
  if (!f) return false;
  size_t size = f.size();
  if (size == 0) {
    f.close();
    return false;
  }

  size_t reserve = RAM_GIF_HEAP_RESERVE + (wifiEnabled ? WEB_HEAP_RESERVE : 0);
  if (size <= MAX_RAM_GIF_BYTES && size + reserve <= ESP.getMaxAllocHeap()) {
    ramGifBuffer = static_cast<uint8_t *>(malloc(size));
    if (ramGifBuffer) {
      digitalWrite(PIN_LCD_CS, HIGH);
      size_t readBytes = f.read(ramGifBuffer, size);
      digitalWrite(PIN_SD_CS, HIGH);
      if (readBytes == size) {
        ramGifSize = size;
        gifOpen = gif.open(ramGifBuffer, static_cast<int>(ramGifSize), gifDraw);
      }
      if (!gifOpen) closeCurrentGif();
    }
  }
  f.close();
  digitalWrite(PIN_SD_CS, HIGH);

  if (gifOpen) {
    logState("INFO", "GIF loaded into RAM (" + String(size / 1024) + " KB)");
  } else {
    gifOpen = gif.open(path.c_str(), gifOpenFile, gifCloseFile, gifReadFile, gifSeekFile, gifDraw);
    if (!gifOpen) return false;
    logState("INFO", "Streaming GIF from microSD (" + String(size / 1024) + " KB, largest heap block " +
             String(ESP.getMaxAllocHeap() / 1024) + " KB)");
  }

  gifOffsetX = (static_cast<int16_t>(SCREEN_W) - static_cast<int16_t>(gif.getCanvasWidth())) / 2;
  gifOffsetY = (static_cast<int16_t>(SCREEN_H) - static_cast<int16_t>(gif.getCanvasHeight())) / 2;
  gifFramesThisPass = 0;
  gifLastFrameShown = false;
  nextGifFrameAt = millis(); // Primo frame subito
  gfx->fillScreen(COLOR_BLACK);
  return true;
}

// Disegna il frame successivo; false se la decodifica fallisce
static bool playNextGifFrame() {
  int delayMs = 0;
  uint32_t frameStartedAt = millis();
  int rc = gif.playFrame(false, &delayMs);
  if (rc < 0) {
    logState("ERROR", "GIF decoding failed (error " + String(gif.getLastError()) + "): " + currentPath);
    return false;
  }
  if (gifFramesThisPass == 0) {
    gifPassStartedAt = frameStartedAt;
    gifPassNominalMs = 0;
  }
  ++gifFramesThisPass;
  gifPassNominalMs += static_cast<uint32_t>(max(MIN_FRAME_DELAY_MS, delayMs));
  // playFrame ritorna 0 quando ha appena disegnato l'ultimo frame: il ciclo
  // e completo allo scadere del suo delay
  gifLastFrameShown = (rc == 0);
  // Il delay parte dall'inizio del frame, cosi il tempo di decodifica non rallenta l'animazione
  nextGifFrameAt = frameStartedAt + scaledMs(static_cast<uint32_t>(max(MIN_FRAME_DELAY_MS, delayMs)));
  return true;
}

static void drawStatic(const String &path) {
  String ext = lower(path);
  if (ext.endsWith(".png")) drawPng(path);
  else drawJpeg(path);
}

// ============================================================================
// SLIDESHOW
// ============================================================================
static void startCurrentImage() {
  ipNoticeActive = false; // Qualunque nuova immagine copre la schermata dell'IP
  closeCurrentGif();
  if (imageCount == 0) {
    currentIsGif = false;
    showStatus("No images", "Copy JPG/PNG/GIF to " + imageDirectory);
    return;
  }
  currentPath = images[currentIndex];
  currentIsGif = isGif(currentPath);
  logState("INFO", "Showing " + String(currentIndex + 1) + "/" + String(imageCount) + ": " + basenameOf(currentPath));

  if (currentIsGif) {
    // Se la GIF non si apre resta gifOpen=false e viene trattata come immagine statica
    if (!openGif(currentPath)) logState("ERROR", "Invalid GIF: " + currentPath);
  } else {
    drawStatic(currentPath);
  }
  slideStartedAt = millis();
}

static void advanceImage() {
  if (imageCount > 0) currentIndex = (currentIndex + 1) % imageCount;
  startCurrentImage();
}

static void previousImage() {
  if (imageCount > 0) currentIndex = (currentIndex == 0) ? imageCount - 1 : currentIndex - 1;
  startCurrentImage();
}

static void serviceSlideshow() {
  if (imageCount == 0) return;
  // In pausa l'immagine resta ferma; una GIF appena aperta disegna comunque il primo frame
  if (slideshowPaused && !(currentIsGif && gifOpen && gifFramesThisPass == 0)) return;
  uint32_t now = millis();

  if (currentIsGif && gifOpen) {
    if (static_cast<int32_t>(now - nextGifFrameAt) < 0) return;

    if (gifLastFrameShown) {
      // Animazione completata (ultimo frame mostrato per tutto il suo delay)
      logState("INFO", "GIF complete: " + String(gifFramesThisPass) + " frame, GIF duration " +
               String(gifPassNominalMs) + " ms, reale " + String(now - gifPassStartedAt) + " ms");
      if (imageCount > 1) {
        advanceImage();
        return;
      }
      if (gifFramesThisPass <= 1) {
        closeCurrentGif(); // GIF di un solo frame e immagine unica: resta fissa senza ridisegnarla
        return;
      }
      gif.reset(); // Immagine unica: ricomincia il loop
      gifFramesThisPass = 0;
      gifLastFrameShown = false;
    }

    if (!playNextGifFrame()) {
      if (gifFramesThisPass > 0) {
        // Frame corrotto a meta animazione: considera il ciclo concluso
        gifLastFrameShown = true;
        nextGifFrameAt = millis() + 100;
      } else {
        closeCurrentGif(); // Nessun frame decodificabile: trattata come immagine statica
      }
    }
    return;
  }

  if (imageCount > 1 && now - slideStartedAt >= scaledMs(SLIDE_MS)) advanceImage();
}

static void drawIpNotice() {
  String ip = WiFi.localIP().toString();
  logState("INFO", "Showing web address: " + ip);
  const int s = UI_SCALE;
  const int mid = SCREEN_H / 2;
  gfx->fillScreen(COLOR_BLACK);
  gfx->setTextSize(2 * s);
  gfx->setTextColor(COLOR_AMBER);
  gfx->setCursor(12 * s, mid - 60 * s);
  gfx->println("PIM");
  gfx->drawFastHLine(12 * s, mid - 36 * s, SCREEN_W - 24 * s, COLOR_AMBER);
  gfx->setTextSize(s);
  gfx->setTextColor(COLOR_WHITE);
  gfx->setCursor(12 * s, mid - 20 * s);
  gfx->println("Open in browser:");
  gfx->setTextSize(IP_TEXT_SIZE);
  gfx->setCursor(12 * s, mid + 2 * s);
  gfx->println(ip);
  const String webAddress = String("http://") + WEB_HOSTNAME + ".local";
  // Use the built-in font's six-pixel character advance to keep the URL on one line.
  gfx->setTextSize(webAddress.length() * 6 * s <= SCREEN_W - 24 * s ? s : 1);
  gfx->setTextColor(0xAD55);
  gfx->setCursor(12 * s, mid + 32 * s);
  gfx->println(webAddress);
}

// Da chiamare dal loop con il bus preso; ritorna true finche la schermata dell'IP e visibile
// (lo slideshow resta fermo, poi l'immagine in corso riparte da capo)
static bool serviceIpNotice() {
  uint32_t now = millis();
  if (ipNoticePending) {
    ipNoticePending = false;
    closeCurrentGif();
    drawIpNotice();
    ipNoticeActive = true;
    ipNoticeEndsAt = now + IP_NOTICE_MS;
    return true;
  }
  if (!ipNoticeActive) return false;
  if (static_cast<int32_t>(now - ipNoticeEndsAt) >= 0) {
    startCurrentImage(); // Azzera ipNoticeActive e ridisegna l'immagine in corso
    return true;
  }
  return true;
}

static bool wifiConfigured() {
  return strlen(WIFI_SSID) > 0 && strcmp(WIFI_SSID, "YOUR_WIFI_SSID") != 0;
}

// Nome file sicuro per la MicroSD: solo lettere, cifre e - _ . spazio
static String safeFileName(String name) {
  name = basenameOf(name);
  String safe;
  for (size_t i = 0; i < name.length(); ++i) {
    char c = name[i];
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
        c == '-' || c == '_' || c == '.' || c == ' ') safe += c;
  }
  safe.trim();
  while (safe.startsWith(".")) safe.remove(0, 1);
  if (safe.length() > 80) safe = safe.substring(safe.length() - 80);
  return safe;
}

// Da chiamare con il bus preso
static String uniqueImagePath(const String &name) {
  String path = imagePath(name);
  if (!SD.exists(path)) return path;
  int dot = name.lastIndexOf('.');
  String stem = dot > 0 ? name.substring(0, dot) : name;
  String suffix = dot > 0 ? name.substring(dot) : "";
  for (unsigned n = 2; n < 1000; ++n) {
    path = imagePath(stem + " (" + n + ")" + suffix);
    if (!SD.exists(path)) return path;
  }
  return "";
}

static const char MP4_HELP[] =
    "PIM plays GIF, PNG, and JPEG files. "
    "Choose Create GIF on the /upload page to convert your MP4.";

static bool isMp4(const uint8_t *magic, size_t len) {
  return len >= 8 && memcmp(magic + 4, "ftyp", 4) == 0;
}

static String extensionFromMagic(const uint8_t *magic, size_t len) {
  if (len >= 3 && magic[0] == 'G' && magic[1] == 'I' && magic[2] == 'F') return ".gif";
  if (len >= 4 && magic[0] == 0x89 && magic[1] == 'P' && magic[2] == 'N' && magic[3] == 'G') return ".png";
  if (len >= 2 && magic[0] == 0xFF && magic[1] == 0xD8) return ".jpg";
  return "";
}

// Dato un file temporaneo completo su MicroSD (chiuso), ne riconosce il formato dai primi
// byte e lo rinomina con nome ed estensione definitivi. Ritorna il percorso finale oppure
// "" (con errorMessage valorizzato) rimuovendo il temporaneo.
static String finalizeIncomingFile(const String &temporary, const uint8_t *magic, size_t magicLen,
                                   const String &requestedName, String &errorMessage) {
  BusLock lock;
  String ext = extensionFromMagic(magic, magicLen);
  if (ext.length() == 0) {
    SD.remove(temporary);
    String hex;
    for (size_t i = 0; i < magicLen; ++i) hex += String(magic[i], HEX) + " ";
    logState("ERROR", "Unrecognized file signature: " + hex);
    errorMessage = isMp4(magic, magicLen) ? String(MP4_HELP) : String("Unsupported format. Send JPG, PNG, or GIF.");
    return "";
  }

  // Il nome finale prende l'estensione dal contenuto reale del file; un'estensione
  // doppia (foto.gif.bin) viene ridotta al solo nome
  String stem = requestedName;
  int dot = stem.lastIndexOf('.');
  if (dot > 0) stem = stem.substring(0, dot);
  if (hasSupportedExtension(stem)) stem = stem.substring(0, stem.lastIndexOf('.'));
  if (stem.length() == 0) stem = "img_" + String(millis());
  String destination = uniqueImagePath(stem + ext);
  if (destination.length() == 0 || !SD.rename(temporary, destination)) {
    SD.remove(temporary);
    errorMessage = "Could not save to the microSD card.";
    return "";
  }
  return destination;
}

// Rilegge la cartella e mostra subito il file appena salvato
static void showNewImage(const String &destination) {
  BusLock lock;
  scanImages();
  for (size_t i = 0; i < imageCount; ++i) {
    if (images[i] == destination) {
      currentIndex = i;
      break;
    }
  }
  startCurrentImage();
}

// Elimina l'immagine numero N (da 1) dell'elenco; reply descrive l'esito
static bool removeImageNumber(long number, String &reply) {
  BusLock lock;
  if (number < 1 || static_cast<size_t>(number) > imageCount) {
    reply = "Invalid image number. Check the image list.";
    return false;
  }
  String removed = images[number - 1];
  bool wasCurrent = removed == currentPath;
  if (wasCurrent) closeCurrentGif(); // Una GIF in streaming tiene il file aperto
  if (SD.remove(removed)) {
    scanImages();
    if (wasCurrent || static_cast<size_t>(number - 1) < currentIndex) {
      if (!wasCurrent && currentIndex > 0) --currentIndex;
      if (currentIndex >= imageCount) currentIndex = 0;
    }
    // Riparte da capo solo se e stata eliminata l'immagine a schermo
    if (wasCurrent) startCurrentImage();
    reply = "Deleted: " + basenameOf(removed);
    logState("INFO", "Deleted: " + removed);
    return true;
  }
  if (wasCurrent) startCurrentImage();
  reply = "Could not delete: " + basenameOf(removed);
  return false;
}

// Elimina piu immagini da numeri (da 1) separati da virgola, riferiti all'elenco attuale (es. "1,3,5").
// Si controllano prima tutti i numeri: se uno non e valido non viene eliminato nulla.
static bool removeImageNumbers(const String &spec, String &reply) {
  BusLock lock;
  long numbers[MAX_IMAGES];
  size_t count = 0;
  const int length = spec.length();
  int start = 0;
  while (start <= length) {
    int comma = spec.indexOf(',', start);
    if (comma < 0) comma = length;
    String token = spec.substring(start, comma);
    token.trim();
    start = comma + 1;
    if (token.isEmpty()) continue;

    bool digits = true;
    for (size_t i = 0; i < token.length(); ++i) digits = digits && isDigit(token[i]);
    long number = token.toInt();
    if (!digits || number < 1 || static_cast<size_t>(number) > imageCount) {
      reply = "Invalid image number: " + token + ". Check the image list.";
      return false;
    }
    bool duplicate = false;
    for (size_t i = 0; i < count; ++i) duplicate = duplicate || numbers[i] == number;
    if (!duplicate) numbers[count++] = number;
  }
  if (count == 0) {
    reply = "Provide one or more comma-separated image numbers.";
    return false;
  }

  // Dal piu alto: eliminare un file non sposta i numeri di quelli che lo precedono
  for (size_t i = 1; i < count; ++i) {
    long item = numbers[i];
    size_t j = i;
    while (j > 0 && numbers[j - 1] < item) {
      numbers[j] = numbers[j - 1];
      --j;
    }
    numbers[j] = item;
  }
  size_t deleted = 0;
  String single;
  for (size_t i = 0; i < count; ++i) {
    if (removeImageNumber(numbers[i], single)) ++deleted;
  }
  reply = count == 1 ? single : "Deleted " + String(deleted) + " of " + String(count) + ".";
  return deleted == count;
}

// ============================================================================
// PAGINA WEB: servita dalla ESP32, carica i file direttamente su MicroSD via Wi-Fi.
// Gira in un task a priorita minima: lo slideshow ha sempre la precedenza.
// ============================================================================
static WebServer webServer(80);
static const char WEB_UPLOAD_TEMP[] = "web-upload.tmp";

// Senza WEB_UI_PASSWORD la pagina e aperta a tutta la rete locale
static bool webPasswordOk() {
#ifdef WEB_UI_PASSWORD
  if (strlen(WEB_UI_PASSWORD) > 0) return webServer.authenticate("pim", WEB_UI_PASSWORD);
#endif
  return true;
}

static bool webAuthorized() {
  if (webPasswordOk()) return true;
  webServer.requestAuthentication(BASIC_AUTH, "PIM");
  return false;
}

static void webSendJson(int code, JsonDocument &doc) {
  String body;
  serializeJson(doc, body);
  webServer.sendHeader("Cache-Control", "no-store");
  webServer.send(code, "application/json", body);
}

static void webSendMessage(int code, bool ok, const String &message) {
  JsonDocument doc;
  doc["ok"] = ok;
  doc[ok ? "message" : "error"] = message;
  webSendJson(code, doc);
}

// Stato dell'upload corrente (il WebServer gestisce una richiesta alla volta)
struct WebUpload {
  File file;
  uint8_t *buffer = nullptr;
  size_t buffered = 0;
  size_t total = 0;
  uint8_t magic[8] = {0};
  size_t magicLen = 0;
  String name;
  String error;
  bool ended = false;
};
static WebUpload webUpload;

static String webTempPath() { return imagePath(WEB_UPLOAD_TEMP); }

// Chiude e azzera l'upload; con discard rimuove anche il file temporaneo
static void webResetUpload(bool discard) {
  {
    BusLock lock;
    if (webUpload.file) webUpload.file.close();
    digitalWrite(PIN_SD_CS, HIGH);
    if (discard) SD.remove(webTempPath());
  }
  free(webUpload.buffer);
  webUpload = WebUpload();
}

static void webFlushUpload() {
  if (webUpload.buffered == 0) return;
  BusLock lock;
  size_t written = webUpload.file.write(webUpload.buffer, webUpload.buffered);
  if (written != webUpload.buffered) webUpload.error = "Could not write to the microSD card. Check its free space.";
  webUpload.buffered = 0;
}

// Chiamata a blocchi dal parser multipart: i dati passano per un buffer da 4 KB e il bus
// e preso solo per ogni scrittura, quindi una GIF in riproduzione continua a girare
static void webUploadData() {
  HTTPUpload &up = webServer.upload();
  WebUpload &u = webUpload;

  if (up.status == UPLOAD_FILE_START) {
    webResetUpload(true);
    u.name = safeFileName(up.filename);
    if (!webPasswordOk()) {
      u.error = "Unauthorized.";
      return;
    }
    u.buffer = static_cast<uint8_t *>(malloc(WEB_UPLOAD_CHUNK));
    if (!u.buffer) {
      u.error = "Insufficient memory.";
      return;
    }
    BusLock lock;
    SD.remove(webTempPath());
    u.file = SD.open(webTempPath(), FILE_WRITE);
    if (!u.file) u.error = "Could not create the file on the microSD card.";
  } else if (up.status == UPLOAD_FILE_WRITE) {
    if (u.error.length()) return; // Il resto del corpo viene scartato
    u.total += up.currentSize;
    if (u.total > MAX_UPLOAD_BYTES) {
      u.error = "File too large (20 MB limit).";
      return;
    }
    if (u.magicLen < sizeof(u.magic)) {
      size_t take = min(sizeof(u.magic) - u.magicLen, up.currentSize);
      memcpy(u.magic + u.magicLen, up.buf, take);
      u.magicLen += take;
    }
    const uint8_t *data = up.buf;
    size_t left = up.currentSize;
    while (left > 0 && u.error.isEmpty()) {
      size_t take = min(left, WEB_UPLOAD_CHUNK - u.buffered);
      memcpy(u.buffer + u.buffered, data, take);
      u.buffered += take;
      data += take;
      left -= take;
      if (u.buffered == WEB_UPLOAD_CHUNK) webFlushUpload();
    }
  } else if (up.status == UPLOAD_FILE_END) {
    if (u.error.isEmpty()) webFlushUpload();
    BusLock lock;
    if (u.file) u.file.close();
    digitalWrite(PIN_SD_CS, HIGH);
    u.ended = true;
  } else if (up.status == UPLOAD_FILE_ABORTED) {
    webResetUpload(true);
  }
}

static void webUploadDone() {
  if (!webAuthorized()) {
    webResetUpload(true);
    return;
  }
  String error = webUpload.error;
  if (error.isEmpty() && !webUpload.ended) error = "No file received.";

  String destination;
  if (error.isEmpty()) {
    destination = finalizeIncomingFile(webTempPath(), webUpload.magic, webUpload.magicLen, webUpload.name, error);
  } else {
    BusLock lock;
    SD.remove(webTempPath());
  }
  webResetUpload(false);

  if (destination.length() == 0) {
    logState("ERROR", "Web upload failed: " + error);
    webSendMessage(error == "Unauthorized." ? 401 : 400, false, error);
    return;
  }
  showNewImage(destination);
  logState("INFO", "File uploaded from browser: " + destination);
  webSendMessage(200, true, basenameOf(destination));
}

// Elenco dalla RAM: nessun accesso alla MicroSD, il bus resta preso per pochi microsecondi
static void webHandleList() {
  if (!webAuthorized()) return;
  JsonDocument doc;
  JsonArray list = doc["images"].to<JsonArray>();
  {
    BusLock lock;
    for (size_t i = 0; i < imageCount; ++i) list.add(basenameOf(images[i]));
    doc["current"] = imageCount > 0 ? static_cast<int>(currentIndex) : -1;
  }
  doc["width"] = SCREEN_W;
  doc["height"] = SCREEN_H;
  doc["heap"] = ESP.getFreeHeap();
  webSendJson(200, doc);
}

static const char *webContentType(const String &path) {
  String p = lower(path);
  if (p.endsWith(".html")) return "text/html; charset=utf-8";
  if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript; charset=utf-8";
  if (p.endsWith(".css")) return "text/css; charset=utf-8";
  if (p.endsWith(".json")) return "application/json";
  if (p.endsWith(".svg")) return "image/svg+xml";
  if (p.endsWith(".png")) return "image/png";
  if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
  if (p.endsWith(".gif")) return "image/gif";
  if (p.endsWith(".webp")) return "image/webp";
  if (p.endsWith(".woff2")) return "font/woff2";
  if (p.endsWith(".woff")) return "font/woff";
  if (p.endsWith(".ico")) return "image/x-icon";
  if (p.endsWith(".txt")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

// Invia un file della MicroSD a blocchi: il bus e preso solo per ogni lettura, mai durante
// l'invio in rete, cosi una GIF in riproduzione non si ferma e un client lento non la blocca.
// Ritorna false (senza aver risposto) se il file non esiste.
static bool webStreamFile(const String &path, const char *contentType, bool gzip, const char *cacheControl) {
  File file;
  size_t size = 0;
  {
    BusLock lock;
    file = SD.open(path, FILE_READ);
    if (file && !file.isDirectory()) {
      size = file.size();
    } else {
      if (file) file.close();
      return false;
    }
  }
  uint8_t *chunk = static_cast<uint8_t *>(malloc(WEB_UPLOAD_CHUNK));
  if (!chunk) {
    BusLock lock;
    file.close();
    webSendMessage(503, false, "Insufficient memory.");
    return true;
  }

  webServer.sendHeader("Cache-Control", cacheControl);
  if (gzip) webServer.sendHeader("Content-Encoding", "gzip");
  webServer.setContentLength(size);
  webServer.send(200, contentType, "");
  NetworkClient &client = webServer.client();
  size_t sent = 0;
  while (sent < size && client.connected()) {
    size_t n;
    {
      BusLock lock;
      n = file.read(chunk, min(WEB_UPLOAD_CHUNK, size - sent));
    }
    if (n == 0 || client.write(chunk, n) != n) break;
    sent += n;
  }
  {
    BusLock lock;
    file.close();
    digitalWrite(PIN_SD_CS, HIGH);
  }
  free(chunk);
  return true;
}

// File dello Studio da /wwwon the microSD card (se il browser accetta gzip si preferisce <file>.gz).
// I file con nome "hashato" (assets/) si possono tenere in cache per sempre.
static bool webServeStatic(String uri) {
  if (webServer.method() != HTTP_GET) return false;
  if (uri.endsWith("/")) uri += "index.html";
  if (!uri.startsWith("/") || uri.indexOf("..") >= 0) return false;

  String path = String(WEB_ROOT) + uri;
  bool gzip = false;
  {
    BusLock lock;
    if (webServer.header("Accept-Encoding").indexOf("gzip") >= 0 && SD.exists(path + ".gz")) {
      path += ".gz";
      gzip = true;
    } else if (!SD.exists(path)) {
      return false;
    }
  }
  const char *cache = uri == "/index.html" ? "no-cache" : "public, max-age=31536000, immutable";
  return webStreamFile(path, webContentType(uri), gzip, cache);
}

static void webHandleRoot() {
  if (!webAuthorized()) return;
  if (webServeStatic("/")) return;
  // Studio non installatoon the microSD card: pagina essenziale, che lo segnala
  webServer.sendHeader("Location", "/upload?studio=missing");
  webServer.send(302, "text/plain", "");
}

static void webHandleImage() {
  if (!webAuthorized()) return;
  long number = webServer.arg("n").toInt();
  String path;
  {
    BusLock lock;
    if (number >= 1 && static_cast<size_t>(number) <= imageCount) path = images[number - 1];
  }
  if (path.isEmpty() || !webStreamFile(path, webContentType(path), false, "no-store")) {
    webSendMessage(404, false, "Image not found.");
  }
}

static void webSendState() {
  JsonDocument doc;
  doc["ok"] = true;
  {
    BusLock lock;
    doc["count"] = imageCount;
    doc["current"] = imageCount > 0 ? static_cast<int>(currentIndex) : -1;
    doc["name"] = imageCount > 0 ? basenameOf(currentPath) : String("");
    doc["paused"] = slideshowPaused;
    doc["speed"] = speedPercent;
    doc["brightness"] = brightnessPercent;
  }
  doc["width"] = SCREEN_W;
  doc["height"] = SCREEN_H;
  webSendJson(200, doc);
}

static void webHandleState() {
  if (!webAuthorized()) return;
  webSendState();
}

// POST /api/pause?on=1 (pausa), on=0 (riprendi); senza parametro inverte lo stato
static void webHandlePause() {
  if (!webAuthorized()) return;
  {
    BusLock lock;
    bool pause = webServer.hasArg("on") ? webServer.arg("on") == "1" : !slideshowPaused;
    if (slideshowPaused && !pause) {
      slideStartedAt = millis();
      nextGifFrameAt = millis();
    }
    slideshowPaused = pause;
  }
  webSendState();
}

// POST /api/speed?x=50|100|200 (0.5x, 1x, 2x)
static void webHandleSpeed() {
  if (!webAuthorized()) return;
  int percent = webServer.arg("x").toInt();
  if (percent != 50 && percent != 100 && percent != 200) {
    webSendMessage(400, false, "Invalid speed. Use 50, 100, or 200.");
    return;
  }
  {
    BusLock lock;
    speedPercent = percent;
  }
  webSendState();
}

// POST /api/brightness?v=5..100 (percentuale); il valore e salvato in NVS
static void webHandleBrightness() {
  if (!webAuthorized()) return;
  int percent = webServer.arg("v").toInt();
  if (percent < BL_MIN_PERCENT || percent > 100) {
    webSendMessage(400, false, "Invalid brightness. Use a value from 5 to 100.");
    return;
  }
  {
    BusLock lock;
    brightnessPercent = percent;
    applyBrightness();
  }
  Preferences prefs;
  if (prefs.begin("frame", false)) {
    prefs.putUChar("bright", static_cast<uint8_t>(percent));
    prefs.end();
  }
  webSendState();
}

// POST /api/delete?n=1,3,5&count=<immagini nell'elenco mostrato>
// count protegge da un elenco vecchio: se la raccolta e cambiata nel frattempo non si elimina nulla
static void webHandleDelete() {
  if (!webAuthorized()) return;
  String reply;
  int code = 400;
  bool ok = false;
  {
    BusLock lock;
    if (webServer.hasArg("count") && static_cast<size_t>(webServer.arg("count").toInt()) != imageCount) {
      reply = "The image list changed. Refresh and try again.";
      code = 409;
    } else {
      ok = removeImageNumbers(webServer.arg("n"), reply);
      if (ok) code = 200;
    }
  }
  webSendMessage(code, ok, reply);
}

static void webHandleShow() {
  if (!webAuthorized()) return;
  long number = webServer.arg("n").toInt();
  String current;
  bool ok;
  {
    BusLock lock;
    ok = number >= 1 && static_cast<size_t>(number) <= imageCount;
    if (ok) {
      currentIndex = number - 1;
      startCurrentImage();
      current = basenameOf(currentPath);
    }
  }
  // La risposta di rete parte a bus libero: un client lento non ferma lo slideshow
  webSendMessage(ok ? 200 : 400, ok, ok ? current : String("Invalid image number."));
}

static void webHandleStep(bool forward) {
  if (!webAuthorized()) return;
  String current;
  {
    BusLock lock;
    if (forward) advanceImage();
    else previousImage();
    current = basenameOf(currentPath);
  }
  webSendMessage(200, true, current);
}

static void webTask(void *) {
  while (WiFi.status() != WL_CONNECTED) vTaskDelay(pdMS_TO_TICKS(500));

  if (MDNS.begin(WEB_HOSTNAME)) MDNS.addService("http", "tcp", 80);

  static const char *collected[] = {"Accept-Encoding"};
  webServer.collectHeaders(collected, 1);
  webServer.on("/", HTTP_GET, webHandleRoot);
  webServer.on("/index.html", HTTP_GET, webHandleRoot);
  webServer.on("/upload", HTTP_GET, []() {
    if (!webAuthorized()) return;
    webServer.send_P(200, "text/html; charset=utf-8", WEB_UI_HTML);
  });
  webServer.on("/carousel", HTTP_GET, []() {
    if (!webAuthorized()) return;
    webServer.send_P(200, "text/html; charset=utf-8", WEB_CAROUSEL_HTML);
  });
  webServer.on("/api/list", HTTP_GET, webHandleList);
  webServer.on("/api/state", HTTP_GET, webHandleState);
  webServer.on("/api/image", HTTP_GET, webHandleImage);
  webServer.on("/api/pause", HTTP_POST, webHandlePause);
  webServer.on("/api/speed", HTTP_POST, webHandleSpeed);
  webServer.on("/api/brightness", HTTP_POST, webHandleBrightness);
  webServer.on("/api/upload", HTTP_POST, webUploadDone, webUploadData);
  webServer.on("/api/delete", HTTP_POST, webHandleDelete);
  webServer.on("/api/show", HTTP_POST, webHandleShow);
  webServer.on("/api/next", HTTP_POST, []() { webHandleStep(true); });
  webServer.on("/api/prev", HTTP_POST, []() { webHandleStep(false); });
  webServer.onNotFound([]() {
    if (!webAuthorized()) return;
    if (!webServeStatic(webServer.uri())) webSendMessage(404, false, "Not found.");
  });
  webServer.begin();
  logState("INFO", "Web interface at http://" + WiFi.localIP().toString() + "/ and http://" + String(WEB_HOSTNAME) + ".local/");

  for (;;) {
    webServer.handleClient();
    vTaskDelay(pdMS_TO_TICKS(2));
  }
}

static void networkTask(void *) {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  logState("INFO", "Connecting to Wi-Fi network: " + String(WIFI_SSID));

  bool connected = false;
  uint32_t disconnectedSince = millis();
  uint32_t lastReconnectAt = millis();

  for (;;) {
    if (WiFi.status() != WL_CONNECTED) {
      if (connected) {
        connected = false;
        disconnectedSince = millis();
        logState("WARN", "Wi-Fi disconnected");
      }
      if (millis() - disconnectedSince > WIFI_RECONNECT_MS && millis() - lastReconnectAt > WIFI_RECONNECT_MS) {
        lastReconnectAt = millis();
        logState("INFO", "Reconnecting to Wi-Fi");
        WiFi.reconnect();
      }
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }

    if (!connected) {
      connected = true;
      ipNoticePending = true;
      logState("INFO", "Wi-Fi connected, IP " + WiFi.localIP().toString() + " (" + String(WiFi.RSSI()) + " dBm)");
    }
    vTaskDelay(pdMS_TO_TICKS(500));
  }
}

// Priorita 0 (sotto il loop, priorita 1). Con due core i task di rete stanno sul core 0 (dove
// gira anche il driver Wi-Fi) e lo slideshow ha il core 1 tutto per se
static void startBackgroundTask(TaskFunction_t task, const char *name, uint32_t stackBytes) {
#if SOC_CPU_CORES_NUM > 1
  xTaskCreatePinnedToCore(task, name, stackBytes, nullptr, 0, nullptr, 0);
#else
  xTaskCreate(task, name, stackBytes, nullptr, 0, nullptr);
#endif
}

void setup() {
  // Buffer ampio: i log di avvio restano in coda finche il monitor seriale non si collega
  Serial.setTxBufferSize(4096);
  Serial.begin(115200);
  // Attende brevemente il monitor seriale USB per non perdere i log di avvio
  while (!Serial && millis() < 1500) delay(10);
  logState("INFO", String("Starting PIM: ") + BOARD_NAME + " | free heap " + String(ESP.getFreeHeap() / 1024) +
           " KB, largest block " + String(ESP.getMaxAllocHeap() / 1024) + " KB");

  boardEarlyInit();
  busMutex = xSemaphoreCreateRecursiveMutex();
  wifiEnabled = wifiConfigured();

  gif.begin(BIG_ENDIAN_PIXELS);

  initBacklight();

  if (!gfx->begin(LCD_SPI_HZ)) {
    logState("ERROR", "Display initialization failed.");
  } else {
    logState("INFO", "Display ready (" + String(SCREEN_W) + "x" + String(SCREEN_H) + ")");
  }

  gfx->fillScreen(COLOR_BLACK);
  TJpgDec.setCallback(jpegOutput);

  // Inizializza SPI per MicroSD (sulle schede con bus separato non tocca il display)
  SPI.begin(PIN_SD_SCLK, PIN_SD_MISO, PIN_SD_MOSI);
  if (!initMicroSD()) {
    showStatus("microSD error", "Insert FAT32 card");
    return;
  }

  imageDirectory = SD.exists(IMAGE_DIR) ? IMAGE_DIR : "/";
  scanImages();
  logState("INFO", "Images found in " + imageDirectory + ": " + String(imageCount) +
           " | free heap " + String(ESP.getFreeHeap() / 1024) + " KB, largest block " +
           String(ESP.getMaxAllocHeap() / 1024) + " KB");

  // Lo Studio (npm run pack:sd) deve stare in /wwwon the microSD card: senza, "/" mostra solo /upload
  if (wifiEnabled) {
    if (SD.exists(String(WEB_ROOT) + "/index.html.gz") || SD.exists(String(WEB_ROOT) + "/index.html")) {
      logState("INFO", String("Studio found at ") + WEB_ROOT + "on the microSD card");
    } else {
      logState("WARN", String("Studio missing: could not find ") + WEB_ROOT + "/index.html.gzon the microSD card. " +
               "Run npm run pack:sd and copy dist-sd/www to the root of the card.");
      if (SD.exists("/dist-sd/www/index.html.gz")) {
        logState("WARN", "Move www from dist-sd to the root of the card.");
      }
    }
  }

  // Prima della rete, quando c'e ancora un blocco di heap abbastanza grande
  if (!ensurePngDecoder()) logState("WARN", "Insufficient memory for the PNG decoder.");

  startCurrentImage();

  if (wifiEnabled) {
    // Il task di rete si limita a collegare e ricollegare il Wi-Fi: basta uno stack piccolo
    startBackgroundTask(networkTask, "network", 6144);
    // Upload, mostra ed elimina avviano la decodifica delle immagini: serve uno stack ampio
    startBackgroundTask(webTask, "web", 16384);
  } else {
    logState("INFO", "Wi-Fi settings are empty. Running the local slideshow.");
  }
}

void loop() {
  {
    BusLock lock;
    if (!serviceIpNotice()) serviceSlideshow();
  }
  delay(1);
}
