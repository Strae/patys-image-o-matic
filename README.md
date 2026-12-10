<!--
SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
SPDX-License-Identifier: MIT
-->

# Paty's Image-o-Matic

Paty's Image-o-Matic creates animated GIFs for small displays. The browser Studio crops images to the panel's native resolution, applies color filters and effects, and adds scrolling text. The GIF library includes randomly generated examples and a calibration pattern for checking alignment and color. The optional [PIM firmware](PIM/README.md) plays JPEG, PNG, and GIF files from a microSD card and hosts a local web interface.

## Run the Studio

Use Node.js 24.21 or later and npm. If you use nvm, run `nvm use` from the project directory.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Run `npm run lint` for the TypeScript checks and `npm run build` to produce the static site in `dist/`. Use `npm run preview` to check the production build locally.

The Studio uses Lit, [Nice Web Components](https://github.com/Strae/nui.sh.litcomponents) (`nui.sh.litcomponents` on npm, maintained by the same author), and a shared Tailwind stylesheet. Display, image-processing, and GIF-export logic lives in `src/lib/`. The `/upload` and `/carousel` pages are served by the PIM firmware and can run independently from the Studio.

## Choose a display

The Studio uses one profile per build. The editor, crop tool, display simulator, sample images, and exports all use that profile's resolution.

| Profile | Board | Panel |
| --- | --- | --- |
| `c6` (default) | Waveshare ESP32-C6-LCD-1.3 | ST7789, 240×240 |
| `32e` | ESP32-32E with a 4-inch display | ST7796S, 320×480 |
| `watch` | Waveshare ESP32-S3-Touch-AMOLED-2.06 (esp32-watch firmware) | AMOLED, 410×502 |

```sh
DISPLAY_TARGET=32e npm run dev
DISPLAY_TARGET=32e npm run build
npm run pack:sd -- 32e
```

Set `defaultTarget` in [config/displays.json](config/displays.json) to change the default. Add or edit entries under `targets` to configure the width, height, and label. For a one-off web build, use a custom value such as `DISPLAY_TARGET="480x320|Landscape display"`. Each side can be 32–2048 pixels. The shape controls in the Studio and simulator apply preview and export masks. They are configured separately under `displays` in the same file.

If you rotate or replace the physical panel, update the corresponding [firmware configuration](PIM/README.md#display-configuration) and build the Studio with matching dimensions.

## Create and export GIFs

1. Open **Studio** and select a generated image, choose a library preset, or upload your own image.
2. Crop to the display, choose effects or filters, and adjust the banner, palette, and timing.
3. Preview the result, then download the GIF. When the firmware hosts the Studio, **Send to frame** saves the GIF on the microSD card and starts playback.

The gallery generates new abstract images in the browser on each page load. You can also create a local collection under `resources/<collection>/` and add JPEG, PNG, or GIF files. In development the Studio shows these collections alongside the generated images. It caches centered, display-sized copies in `.display-cache/` and keeps the originals. The development crop tool can save new images directly to a collection.

Production builds exclude local collections by default. To include a collection you are authorized to distribute, use `INCLUDE_LOCAL_IMAGES=1 npm run build` or set the same variable when running `pack:sd`. The latter also accepts `--skip-images` to exclude local collections. Image editing and GIF encoding run in the browser. The Studio includes Cantarell and Fira Mono as local fonts. You can also load a custom font for a banner from your device. Editing an animated source GIF requires browser support for `ImageDecoder` (available in Chromium browsers). Cropping an animated source produces a still image.

## Install on PIM

Build the firmware for your board using the [PIM guide](PIM/README.md). Then package the Studio with the matching profile.

```sh
npm run pack:sd -- c6
# For the ESP32-32E, use: npm run pack:sd -- 32e
```

Copy `dist-sd/www` to the root of the microSD card as `/www`. Copy your JPEG, PNG, and GIF files to `/images`. With Wi-Fi configured, open `http://patys-image-o-matic.local/` or the IP address shown on the display. `/upload` manages images and `/carousel` controls playback.

Run `npm run pack:sd -- 32e --overwrite` to replace an existing local SD package. Replace the old `/www` directory on the card with the new one so old assets do not accumulate.

## Install on the watch

The [esp32-watch](https://github.com/Strae/esp32-watch) firmware hosts the Studio from its **Studio** app and saves what you send in `/upload` on the microSD card; its **Galleria** app sets it as the watch face wallpaper. The watch shows still images only: it answers `"still": true` on `/api/state`, so **Send to frame** sends the first frame as a 410×502 baseline JPEG instead of the GIF.

```sh
npm run pack:sd -- watch --skip-images --out dist-sd-watch
```

Copy `dist-sd-watch/www` to the root of the card as `/www`. Open the Studio app on the watch and browse to the address it shows from a phone or computer on the same Wi-Fi network. See the [Studio app guide](https://github.com/Strae/esp32-watch/blob/main/docs/en/apps/Studio.md) in the [esp32-watch](https://github.com/Strae/esp32-watch) repository.

## Contributing

Open an issue or pull request. For display or playback issues, include the board, resolution, browser or Arduino core version, and steps to reproduce. Before submitting a change, run the TypeScript checks and build both supported profiles. For firmware changes, compile for both boards.

## Use of AI

AI models and coding agents helped build and test this project, with every change reviewed by the maintainer. See [AI.md](AI.md).

## License

Project source, documentation, and the sample generator are MIT-licensed by [Strae](https://github.com/Strae). See [LICENSE](LICENSE). Libraries and fonts retain their upstream terms. [CREDITS.md](CREDITS.md) records the dependency licenses and the requirements for distributing compiled firmware.
