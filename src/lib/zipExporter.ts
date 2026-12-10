// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import JSZip from 'jszip';
import { ANIMATION_REGISTRY, generateGif } from './gifGenerator';
import { DISPLAY_DESCRIPTION, DISPLAY_RES_FILE } from './target';

export async function exportAllGifsAsZip(
  onProgress?: (current: number, total: number, currentName: string) => void
): Promise<Blob> {
  const zip = new JSZip();
  const folder = zip.folder(`iot_${DISPLAY_RES_FILE}_display_gifs`);

  const items = Object.entries(ANIMATION_REGISTRY);
  const total = items.length;

  for (let i = 0; i < total; i++) {
    const [id, item] = items[i];
    if (onProgress) {
      onProgress(i + 1, total, item.meta.title);
    }

    const res = await generateGif(id, {
      fps: item.meta.defaultFps,
      durationSec: item.meta.durationSec,
      colorCount: 128,
      bgColor: item.meta.recommendedBg,
    });

    const filename = `${id}_${DISPLAY_RES_FILE}.gif`;
    folder?.file(filename, res.blob);

    // Brief yield for UI responsiveness
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  // Include a README.txt for the IoT engineer
  folder?.file(
    'README.txt',
    `${DISPLAY_DESCRIPTION} (${DISPLAY_RES_FILE}) - ANIMATED GIF TEST PACK
=============================================================
Resolution: ${DISPLAY_RES_FILE} pixels

- Generated abstract images with scrolling banners
- Calibration pattern for alignment, colors, and frame timing

Copy the GIFs to /images on the microSD card or open the frame's upload page.
Use http://patys-image-o-matic.local/ or the IP address shown on the display.
The /carousel page shows the current image and controls playback.
`
  );

  return await zip.generateAsync({ type: 'blob' });
}
