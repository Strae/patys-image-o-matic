// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

export const PRIVACY_POINTS = [
  { title: 'Local image processing', text: 'The Studio processes images and custom fonts in your browser. The crop tool can save to the development server when you choose Save.' },
  { title: 'Generated examples and bundled fonts', text: 'The examples are generated in your browser. The application serves its fonts and libraries from the same origin.' },
  { title: 'PIM connection', text: 'Sending a file to PIM stores it on the microSD card. The frame uses plain HTTP on your local network.' },
];

export const CREDIT_SECTIONS = [
  {
    title: 'Web Studio',
    items: [
      { name: 'Lit', license: 'BSD-3-Clause', url: 'https://lit.dev/' },
      { name: 'Nice Web Components', license: 'MIT', url: 'https://github.com/Strae/nui.sh.litcomponents' },
      { name: 'gifenc', license: 'MIT', url: 'https://github.com/mattdesl/gifenc' },
      { name: 'JSZip', license: 'MIT (selected from dual license)', url: 'https://github.com/Stuk/jszip' },
      { name: 'Lucide (with Feather icons)', license: 'ISC and MIT', url: 'https://github.com/lucide-icons/lucide' },
      { name: 'Tailwind CSS', license: 'MIT', url: 'https://github.com/tailwindlabs/tailwindcss' },
      { name: 'Cantarell and Fira Mono via Fontsource', license: 'OFL-1.1', url: 'https://fontsource.org/' },
    ],
  },
  {
    title: 'PIM firmware',
    items: [
      { name: 'Arduino-ESP32', license: 'LGPL-2.1 with upstream component notices', url: 'https://github.com/espressif/arduino-esp32' },
      { name: 'Arduino_GFX', license: 'BSD-2-Clause and upstream source notices', url: 'https://github.com/moononournation/Arduino_GFX' },
      { name: 'AnimatedGIF', license: 'Apache-2.0', url: 'https://github.com/bitbank2/AnimatedGIF' },
      { name: 'PNGdec', license: 'Apache-2.0 and upstream component notices', url: 'https://github.com/bitbank2/PNGdec' },
      { name: 'TJpg_Decoder', license: 'Upstream source notices', url: 'https://github.com/Bodmer/TJpg_Decoder' },
      { name: 'ArduinoJson', license: 'MIT', url: 'https://github.com/bblanchon/ArduinoJson' },
    ],
  },
];
