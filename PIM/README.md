<!--
SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
SPDX-License-Identifier: MIT
-->

# PIM firmware

PIM plays JPEG, PNG, and animated GIF files from microSD and can host Paty's Image-o-Matic over Wi-Fi. Static images change every ten seconds at normal speed. When several images are present, each GIF plays once before the firmware advances. A single GIF repeats.

## Supported hardware

| Board | Arduino IDE board | Panel | microSD |
| --- | --- | --- | --- |
| Waveshare ESP32-C6-LCD-1.3 | ESP32C6 Dev Module | ST7789, 240×240 | Shared SPI bus, 4 MHz |
| ESP32-32E with 4-inch display | ESP32 Dev Module | ST7796S, 320×480 | Dedicated SPI bus, 20 MHz |

The ESP32-32E profile assumes 4 MB of flash, external USB UART, and an unused XPT2046 touch controller. Verify its pin mapping against your board revision before flashing.

## Prepare and build

1. Format a microSD card as FAT32. Create an `images` directory and copy images into it. If that directory is absent, PIM reads images from the root of the card.
2. Copy [secrets.example.h](secrets.example.h) to `secrets.h` in the firmware directory. Set `WIFI_SSID` and `WIFI_PASSWORD` for local web access. Leave the SSID empty for SD-only playback. Git ignores the local secrets file.
3. Build and flash using one of the methods below. Open the serial monitor at 115200 baud to check startup.

### Arduino IDE

Install **esp32 by Espressif Systems** 3.x through Boards Manager. If the board package is missing, add [Espressif's board package index](https://espressif.github.io/arduino-esp32/package_esp32_index.json) in the IDE preferences.

Install **GFX Library for Arduino** (Arduino_GFX), **AnimatedGIF**, **PNGdec**, **TJpg_Decoder**, and **ArduinoJson** 7.x through Library Manager. Open `PIM.ino` and choose the matching board and serial port. Select **Huge APP** as the partition scheme. On the Waveshare, enable **USB CDC On Boot**. On the ESP32-32E, select **4 MB** flash.

If the Waveshare fails to enter upload mode, hold **BOOT**, briefly press **RESET**, then release **BOOT** and try again.

### PlatformIO

[platformio.ini](platformio.ini) uses the pioarduino ESP32 platform for Arduino-ESP32 3.x. From the project root, choose the environment for your board.

```sh
pio run -d PIM -e esp32-c6-devkitm-1
pio run -d PIM -e esp32-32e-4inch
```

Append `-t upload` to the matching command to flash over USB. Use `pio device monitor -b 115200` to read the serial log.

## Display configuration

[board.h](board.h) selects the profile by ESP32 target. Each `board_*.h` file defines the driver, GPIO pin mapping, SPI frequency, native dimensions, and `LCD_ROTATION`. The firmware derives the effective width and height from the rotation and publishes them through `/api/list` and `/api/state`. The built-in upload page uses those dimensions when resizing images or creating GIFs.

Update `LCD_ROTATION` for landscape orientation and use a matching web build, such as `npm run pack:sd -- "480x320|ESP32-32E landscape"`. For a new board, add a profile header and a selector in `board.h`.

## Web interface

The firmware identifies itself as PIM and advertises the name `patys-image-o-matic.local`. When upgrading from PhotoFrame, update bookmarks and use the new `pim` username if you enabled HTTP authentication.

When Wi-Fi connects, the display shows the frame's IP address for five seconds. Open that IP or `http://patys-image-o-matic.local/` from the same network.

| Path | Function |
| --- | --- |
| `/` | Hosts the Studio from `/www` on the microSD card. Redirects to upload if the Studio is absent. |
| `/upload` | Upload, resize, create GIFs from still images or video, and delete or select images. |
| `/carousel` | Show the current image, pause, skip, and adjust speed or brightness. |

Follow the [Studio installation steps](../README.md#install-on-pim) to package `/www`. For optional password protection, define `WEB_UI_PASSWORD` in `secrets.h` and sign in as `pim`. The firmware uses plain HTTP, including for authentication. Use it on a trusted local network.

### HTTP API

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/list` | Image names, current index, display dimensions, and free heap. |
| GET | `/api/state` | Playback state, current image, speed, brightness, and display dimensions. |
| GET | `/api/image?n=N` | Streams image number N from the card. |
| POST | `/api/upload` | Multipart upload with a `file` part, up to 20 MB. |
| POST | `/api/show?n=N` | Play image number N. |
| POST | `/api/delete?n=1,3,5&count=N` | Delete the selected images. An optional stale count returns HTTP 409. |
| POST | `/api/next`, `/api/prev` | Change the current image. |
| POST | `/api/pause?on=1` | Pause with `1`, resume with `0`, or toggle if omitted. |
| POST | `/api/speed?x=100` | Set speed to `50`, `100`, or `200` percent. |
| POST | `/api/brightness?v=100` | Set brightness from `5` to `100` percent. |

Image numbers in requests are one-based. The `current` index in JSON responses is zero-based, or `-1` when the card contains no images.

## Troubleshooting

- **microSD error.** Reseat the FAT32 card with the frame powered off. Check the serial log, try another card or lower `SD_SPI_HZ`. The [SDProbe sketch](SDProbe/SDProbe.ino) can test the Waveshare's SD slot independently.
- **Black or inverted display.** Check the profile's pins, SPI clock, rotation, and driver inversion setting.
- **Sketch too large.** Select the **Huge APP** partition scheme.
- **Missing Studio.** Check that the card contains `/www/index.html.gz` and its accompanying assets.
- **PNG decoding fails.** Check the serial log for free heap. The firmware reserves the decoder buffer before starting Wi-Fi.
- **Slow playback.** Export at the display's native resolution and prefer effects that change fewer pixels. Large GIFs stream from microSD. Use baseline JPEGs.

Project code is MIT-licensed by [Strae](https://github.com/Strae). See [LICENSE](../LICENSE) and [CREDITS.md](../CREDITS.md) for third-party firmware redistribution terms.
