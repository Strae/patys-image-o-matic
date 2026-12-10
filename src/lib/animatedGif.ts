// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

// GIF animate come sorgente dello Studio: i frame si decodificano nel browser (API ImageDecoder,
// disponibile in Chrome, Edge e browser basati su Chromium) e si sceglie il frame in base al tempo,
// cosi effetti, filtri e banner si applicano a ogni frame. Dove ImageDecoder non esiste la GIF resta
// un'immagine statica (primo frame), come prima.

export interface AnimatedSource {
  frames: ImageBitmap[];
  /** Istante di inizio di ogni frame nel loop, in ms */
  startsMs: number[];
  /** Durata di un giro completo della GIF, in ms */
  durationMs: number;
  /** Frame originali della GIF (frames.length puo essere minore se ne sono stati scartati alcuni) */
  sourceFrameCount: number;
  width: number;
  height: number;
}

interface DecodedFrame {
  image: VideoFrame;
}

interface ImageDecoderLike {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } };
  decode(options: { frameIndex: number }): Promise<DecodedFrame>;
  close(): void;
}

type ImageDecoderConstructor = new (init: { data: ArrayBuffer; type: string }) => ImageDecoderLike;

// Memoria massima per i frame decodificati (RGBA): oltre si scartano frame a intervalli regolari
const MAX_FRAME_BYTES = 256 * 1024 * 1024;
// Ritardi nulli o minimi vengono letti come 100 ms, come fanno i browser
const MIN_DELAY_MS = 20;
const DEFAULT_DELAY_MS = 100;

export function isGifUrl(url: string): boolean {
  return /\.gif(?:[?#]|$)/i.test(url);
}

export function animatedGifSupported(): boolean {
  return typeof (globalThis as { ImageDecoder?: unknown }).ImageDecoder === 'function';
}

/**
 * Decodifica tutti i frame di una GIF. Ritorna null se non e animata (un solo frame) o se il
 * browser non sa decodificarla.
 */
export async function loadAnimatedGif(url: string): Promise<AnimatedSource | null> {
  if (!animatedGifSupported()) return null;
  const Decoder = (globalThis as unknown as { ImageDecoder: ImageDecoderConstructor }).ImageDecoder;

  const response = await fetch(url);
  if (!response.ok) return null;
  const decoder = new Decoder({ data: await response.arrayBuffer(), type: 'image/gif' });
  try {
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (count < 2) return null;

    // Prima decodifica per conoscere le dimensioni e quanti frame stanno in memoria
    const first = await decoder.decode({ frameIndex: 0 });
    const width = first.image.displayWidth;
    const height = first.image.displayHeight;
    first.image.close();
    const maxFrames = Math.max(2, Math.floor(MAX_FRAME_BYTES / (width * height * 4)));
    const stride = Math.max(1, Math.ceil(count / maxFrames));

    const frames: ImageBitmap[] = [];
    const delays: number[] = [];
    let carriedMs = 0; // ritardo dei frame scartati, aggiunto al frame tenuto
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      const raw = image.duration ? image.duration / 1000 : 0;
      const delay = raw >= MIN_DELAY_MS ? raw : DEFAULT_DELAY_MS;
      if (i % stride === 0) {
        frames.push(await createImageBitmap(image));
        delays.push(delay + carriedMs);
        carriedMs = 0;
      } else {
        carriedMs += delay;
        delays[delays.length - 1] += delay;
      }
      image.close();
    }

    const startsMs: number[] = [];
    let total = 0;
    for (const delay of delays) {
      startsMs.push(total);
      total += delay;
    }
    return { frames, startsMs, durationMs: total, sourceFrameCount: count, width, height };
  } finally {
    decoder.close();
  }
}

/** Frame da mostrare all'istante timeSec (il loop della GIF si ripete) */
export function frameAt(source: AnimatedSource, timeSec: number): ImageBitmap {
  const t = (((timeSec * 1000) % source.durationMs) + source.durationMs) % source.durationMs;
  let low = 0;
  let high = source.startsMs.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (source.startsMs[mid] <= t) low = mid;
    else high = mid - 1;
  }
  return source.frames[low];
}

/**
 * Durata e FPS della GIF generata per una sorgente animata: la durata e un multiplo del loop
 * della sorgente (almeno 1 s, al massimo 12 s) cosi il ciclo si chiude senza salti; gli FPS
 * seguono il ritmo originale dentro i limiti dei cursori dello Studio.
 */
export function suggestedTiming(source: AnimatedSource): { durationSec: number; fps: number } {
  const loopSec = source.durationMs / 1000;
  const repeats = Math.max(1, Math.ceil(1 / loopSec));
  const durationSec = Math.min(12, Math.round(loopSec * repeats * 100) / 100);
  const nativeFps = source.sourceFrameCount / loopSec;
  return { durationSec, fps: Math.min(30, Math.max(10, Math.round(nativeFps))) };
}
