<!--
SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
SPDX-License-Identifier: MIT
-->

# Credits and third-party licenses

[Strae](https://github.com/Strae) licenses the project source and documentation under the [MIT License](LICENSE). The following dependencies retain their own copyright and license terms. The source repository uses package manifests to obtain them. The browser bundle includes a copy of the project license and `THIRD-PARTY-NOTICES.txt`, assembled from the installed dependencies and included in both `dist/` and the SD package.

## Browser bundle

| Dependency | License | Purpose |
| --- | --- | --- |
| [Lit](https://github.com/lit/lit) | BSD-3-Clause | Web components and reactive templates |
| [Nice Web Components](https://github.com/Strae/nui.sh.litcomponents) | MIT | Studio buttons, sliders, text fields, selects, and clipboard controls |
| [gifenc](https://github.com/mattdesl/gifenc) | MIT | GIF encoding |
| [JSZip](https://github.com/Stuk/jszip) | MIT selected from MIT or GPL-3.0-or-later | GIF archive download |
| [pako](https://github.com/nodeca/pako) | MIT and Zlib | Compression through JSZip |
| [Lucide](https://github.com/lucide-icons/lucide) | ISC, with MIT notices for Feather-derived icons | UI icons |
| [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) | MIT | Styles |
| [Vite](https://github.com/vitejs/vite) and [Rolldown](https://github.com/rolldown/rolldown) | MIT with upstream notices | Build tooling and emitted runtime helpers |
| [Cantarell](https://fontsource.org/fonts/cantarell) and [Fira Mono](https://fontsource.org/fonts/fira-mono) | SIL OFL 1.1 | Locally served Latin WOFF2 fonts (regular and bold) |

Nice Web Components also contains the Notebook and Nature theme presets, adapted from the [tweakcn theme registry](https://github.com/jnsahaj/tweakcn) by [Sahaj Jain](https://github.com/jnsahaj) under the Apache License 2.0 (see the library's `THIRD-PARTY-NOTICES.md` and `licenses/Apache-2.0.txt`). The original presets are [Notebook](https://tweakcn.com/r/themes/notebook.json) and [Nature](https://tweakcn.com/r/themes/nature.json). The Studio uses only the default theme, so these presets are not in its build. Using one of them would require adding the Apache 2.0 notice to `THIRD-PARTY-NOTICES.txt`.

The build includes the full font licenses and copyright notices, including the [original Fira Mono attribution](https://github.com/google/fonts/blob/main/ofl/firamono/OFL.txt). The fonts remain separate works under their own licenses. OFL allows bundling with software and prohibits selling the fonts by themselves. Check any Reserved Font Names before distributing a modified font.

The lockfile records exact npm versions. TypeScript uses Apache-2.0 and its installed type packages use MIT. Sharp uses Apache-2.0. Its optional prebuilt libvips package uses LGPL-3.0-or-later and includes upstream components under their own terms. Sharp and libvips run on the build machine to resize local collections. Lightning CSS uses MPL-2.0 and runs as part of the build tooling. These native tools are excluded from the web and SD packages.

## Firmware

| Dependency | License or upstream notice |
| --- | --- |
| [ArduinoJson 7.4.3](https://github.com/bblanchon/ArduinoJson/blob/v7.4.3/LICENSE.txt) | MIT |
| [AnimatedGIF 2.2.3](https://github.com/bitbank2/AnimatedGIF) | Apache-2.0 |
| [PNGdec 1.1.6](https://github.com/bitbank2/PNGdec/blob/master/LICENSE) | Apache-2.0, with notices in the bundled compression code |
| [GFX Library for Arduino / Arduino_GFX 1.7.0](https://github.com/moononournation/Arduino_GFX/blob/master/license.txt) | BSD-2-Clause-style top-level notice. Preserve additional notices in upstream driver sources. |
| [TJpg_Decoder 1.1.0](https://github.com/Bodmer/TJpg_Decoder/blob/master/license.txt) | BSD-2-Clause-style terms for Bodmer’s code and ChaN’s permissive TJpgDec terms. |
| [Arduino-ESP32 3.3.13](https://github.com/espressif/arduino-esp32/blob/master/LICENSE.md) | LGPL-2.1 top-level license. Core components carry additional upstream terms. |
| [ESP-IDF 5.5.6](https://github.com/espressif/esp-idf/blob/master/LICENSE) | Apache-2.0 top-level license, with separate terms for some components. |

The Studio and PIM source can be published under MIT with these dependencies referenced separately. Distributing a linked firmware image also involves the licenses of the resolved libraries, Arduino-ESP32, ESP-IDF, and linked components. Before publishing a binary, record the exact resolved versions, retain their required notices, and satisfy the corresponding-source and relinking requirements of the applicable LGPL terms. Keep the upstream license texts, corresponding source, and any required relinkable objects with that release.

## Example images and privacy

The Studio renders abstract sample images locally on every page load. It processes user-supplied images and fonts in the browser. If you choose **Save** in development or **Send to frame**, your own development server or PIM receives the file. The interface serves its libraries and fonts locally and includes no analytics or trackers.
