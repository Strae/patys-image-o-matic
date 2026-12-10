// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

// Ritaglio e ridimensionamento per il display della scheda scelta in fase di compilazione.
// Il formato ideale per la scheda e' esattamente DISPLAY_W x DISPLAY_H (nessun ridimensionamento
// sul dispositivo, l'immagine riempie lo schermo) in JPEG baseline: pochi KB, caricato in RAM.
import { DISPLAY_H, DISPLAY_W } from './target';

export const DISPLAY_SIZE = { width: DISPLAY_W, height: DISPLAY_H };

export interface CropRegion {
  x: number; // angolo in alto a sinistra, in pixel dell'immagine originale
  y: number;
  width: number; // dimensioni della regione, in pixel dell'immagine originale
  height: number; // (stesse proporzioni dello schermo)
}

/**
 * Crop la regione e la riduce alla risoluzione del display. Le riduzioni forti avvengono
 * a passi di meta' per evitare l'aliasing di un unico ridimensionamento.
 */
export function renderCrop(image: CanvasImageSource, region: CropRegion): HTMLCanvasElement {
  let source: CanvasImageSource = image;
  let { x, y, width: sourceW, height: sourceH } = region;
  while (sourceW / 2 > DISPLAY_W && sourceH / 2 > DISPLAY_H) {
    const halfW = Math.round(sourceW / 2);
    const halfH = Math.round(sourceH / 2);
    const step = document.createElement('canvas');
    step.width = halfW;
    step.height = halfH;
    const ctx = step.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, x, y, sourceW, sourceH, 0, 0, halfW, halfH);
    source = step;
    x = 0;
    y = 0;
    sourceW = halfW;
    sourceH = halfH;
  }
  const output = document.createElement('canvas');
  output.width = DISPLAY_W;
  output.height = DISPLAY_H;
  const ctx = output.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, x, y, sourceW, sourceH, 0, 0, DISPLAY_W, DISPLAY_H);
  return output;
}

export type CropFormat = 'jpeg' | 'png';

export function canvasToBlob(canvas: HTMLCanvasElement, format: CropFormat): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not convert the image'))),
      format === 'jpeg' ? 'image/jpeg' : 'image/png',
      format === 'jpeg' ? 0.9 : undefined
    );
  });
}

export function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read the image'));
    img.src = URL.createObjectURL(blob);
  });
}

/** Nome file sicuro: lettere, numeri, "-" e "_" */
export function safeFileStem(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return stem || 'image';
}

/**
 * Solo con `npm run dev`: salva l'immagine in resources/<cartella>/ tramite il server di
 * sviluppo (plugin in vite.config.ts), cosi' compare subito nella galleria dello Studio.
 */
export async function saveToResources(blob: Blob, folder: string, fileName: string): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const data = btoa(binary);
  const response = await fetch('/__resources/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder, fileName, data }),
  });
  const result = (await response.json().catch(() => ({}))) as { path?: string; error?: string };
  if (!response.ok || !result.path) throw new Error(result.error ?? `Could not save (HTTP ${response.status})`);
  return result.path;
}
