// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

/** Detect the PIM firmware on the current origin. */
export async function frameIsReachable(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch('/api/state', { cache: 'no-store', signal });
    return response.ok && Boolean(response.headers.get('content-type')?.includes('application/json'));
  } catch {
    return false;
  }
}

/** Carica un file sulla microSD della cornice; la cornice lo mostra subito */
export function uploadToFrame(blob: Blob, filename: string, onProgress?: (fraction: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', blob, filename);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: { ok?: boolean; message?: string; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // risposta non JSON: si usa il codice HTTP
      }
      if (xhr.status === 200) resolve(body.message ?? filename);
      else reject(new Error(body.error ?? `HTTP error ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('Connection to the frame lost.'));
    xhr.send(form);
  });
}

/**
 * True when the frame shows still images only (the esp32-watch firmware answers
 * {"still": true} on /api/state): "Send to frame" then sends one JPEG, not the GIF.
 */
export async function frameWantsStill(): Promise<boolean> {
  try {
    const response = await fetch('/api/state', { cache: 'no-store' });
    const state = (await response.json()) as { still?: boolean };
    return state.still === true;
  } catch {
    return false;
  }
}

/** First frame of an image (a GIF too) as a baseline JPEG of the given size. */
export async function stillJpeg(blob: Blob, width: number, height: number, quality = 0.88): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((jpeg) => (jpeg ? resolve(jpeg) : reject(new Error('JPEG export failed.'))), 'image/jpeg', quality)
  );
}
