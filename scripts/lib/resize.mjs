// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

// Ridimensiona le immagini di resources/ alla risoluzione della scheda, senza toccare gli
// originali (che possono essere ad alta risoluzione). Il risultato sta in una cache
// (.display-cache/<LxA>/<hash>/<nome>), cosi' le esecuzioni successive riusano i file gia fatti.
//
// - Ritaglio solo se serve, al centro, con il metodo "fit/zoom": l'immagine piu grande possibile
//   senza lasciare spazi vuoti (cover); se le proporzioni coincidono e' un semplice ridimensionamento.
// - Colori ottimizzati: PNG a palette (256 colori, con dithering), GIF a 128 colori, JPEG a qualita'
//   84 baseline (il decoder del firmware non legge i JPEG progressivi).
// - Le GIF restano animate: tutti i frame vengono ridimensionati e ritagliati allo stesso modo.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

// Da cambiare quando cambiano le impostazioni qui sotto: invalida la cache
const RESIZE_VERSION = 1;
const JPEG_QUALITY = 84;
const PNG_COLORS = 256;
const GIF_COLORS = 128;
const POOL_SIZE = 4;

function formatOf(file) {
  const extension = path.extname(file).slice(1).toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'jpeg';
  if (extension === 'png' || extension === 'gif') return extension;
  throw new Error(`Formato non supportato: ${file}`);
}

async function convert(source, destination, format, width, height) {
  const resize = { width, height, fit: 'cover', position: 'centre', kernel: 'lanczos3' };
  if (format === 'gif') {
    await sharp(source, { animated: true, limitInputPixels: false })
      .resize(resize)
      .gif({ colours: GIF_COLORS, effort: 7, dither: 1 })
      .toFile(destination);
  } else if (format === 'png') {
    // Il display non ha trasparenza: i pixel trasparenti diventano neri
    await sharp(source, { limitInputPixels: false })
      .rotate()
      .resize(resize)
      .flatten({ background: '#000000' })
      .png({ palette: true, colours: PNG_COLORS, quality: 90, effort: 7, dither: 1 })
      .toFile(destination);
  } else {
    await sharp(source, { limitInputPixels: false })
      .rotate()
      .resize(resize)
      .flatten({ background: '#000000' })
      .jpeg({ quality: JPEG_QUALITY, progressive: false, chromaSubsampling: '4:2:0', optimizeCoding: true })
      .toFile(destination);
  }
}

/**
 * Ridimensiona un'immagine e ritorna il file risultante nella cache
 * @returns {Promise<{file: string, bytesIn: number, bytesOut: number, cached: boolean}>}
 */
export async function resizeForDisplay(source, cacheRoot, width, height) {
  const info = fs.statSync(source);
  const hash = crypto
    .createHash('sha1')
    .update(`${RESIZE_VERSION}|${width}x${height}|${path.resolve(source)}|${info.size}|${info.mtimeMs}`)
    .digest('hex')
    .slice(0, 12);
  const directory = path.join(cacheRoot, `${width}x${height}`, hash);
  const file = path.join(directory, path.basename(source));
  if (fs.existsSync(file) && fs.statSync(file).size > 0) {
    return { file, bytesIn: info.size, bytesOut: fs.statSync(file).size, cached: true };
  }
  fs.mkdirSync(directory, { recursive: true });
  // Si scrive su un temporaneo e si rinomina: un'interruzione non lascia file a meta' nella cache
  const temporary = `${file}.tmp${path.extname(file)}`;
  await convert(source, temporary, formatOf(source), width, height);
  fs.renameSync(temporary, file);
  return { file, bytesIn: info.size, bytesOut: fs.statSync(file).size, cached: false };
}

/**
 * Ridimensiona piu immagini in parallelo (poche alla volta: sharp usa gia piu thread)
 * @param {string[]} sources percorsi assoluti
 * @param {(source: string, error: Error) => void} onError chiamata per i file non elaborabili
 * @returns {Promise<Map<string, {file: string, bytesIn: number, bytesOut: number, cached: boolean}>>}
 */
export async function resizeAll(sources, cacheRoot, width, height, onError) {
  const results = new Map();
  let next = 0;
  const worker = async () => {
    while (next < sources.length) {
      const source = sources[next++];
      try {
        results.set(source, await resizeForDisplay(source, cacheRoot, width, height));
      } catch (error) {
        onError(source, error instanceof Error ? error : new Error(String(error)));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(POOL_SIZE, sources.length) }, worker));
  return results;
}
