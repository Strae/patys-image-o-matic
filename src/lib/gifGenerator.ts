// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { GifExportOptions, RenderContext, TestAnimationMeta } from '../types';
import { drawDisplayCalibrationTest } from './animations/testPatternRenderer';
import { DEFAULT_BANNER_STYLE, bannerFont, drawHighContrastSlowBanner } from './animations/bannerRenderer';
import { ensureFontLoaded, FIRA_MONO_FAMILY } from './bannerFonts';
import {
  GENERATED_SAMPLES,
  drawImageCover,
  getLoadedSampleImage,
  loadSampleImage,
} from './sampleImages';
import { applyPreEffects, applyPostEffects } from './imageEffects';
import { DEFAULT_DISPLAY_ID, clipToDisplay } from './displays';
import { frameAt } from './animatedGif';
import { DISPLAY_H, DISPLAY_RES, DISPLAY_RES_FILE, DISPLAY_W } from './target';

export interface GeneratedGifResult {
  blob: Blob;
  dataUrl: string;
  sizeBytes: number;
  frameCount: number;
  durationSec: number;
  fps: number;
  width: number;
  height: number;
}

type RegistryEntry = {
  meta: TestAnimationMeta;
  render: (rc: RenderContext) => void;
};

function sampleRegistryEntries(): Record<string, RegistryEntry> {
  const entries: Record<string, RegistryEntry> = {};
  for (const image of GENERATED_SAMPLES) {
    const id = `sample-${image.number}`;
    entries[id] = {
      meta: {
        id,
        title: image.label,
        subtitle: 'Generated example',
        subject: 'photo',
        durationSec: 10.0,
        defaultFps: 12,
        description: 'An abstract image with a scrolling banner.',
        testPurpose: 'Check color transitions and banner legibility.',
        tags: ['Generated', 'Banner', '10s'],
        recommendedBg: '#000000',
        isPhotoBased: true,
        hasBanner: true,
        imageUrl: image.url,
        bannerText: `• ${image.label.toUpperCase()} • PATY’S IMAGE-O-MATIC •`,
      },
      render: (rc) => {
        const img = getLoadedSampleImage(image.url);
        if (img) {
          drawImageCover(rc.ctx, img, rc.width, rc.height);
        } else {
          rc.ctx.fillStyle = '#000000';
          rc.ctx.fillRect(0, 0, rc.width, rc.height);
        }
        if (rc.showBanner) {
          drawHighContrastSlowBanner(rc.ctx, rc.timeSec, rc.loopDurationSec, rc.customBannerText, rc.bannerStyle);
        }
      },
    };
  }
  return entries;
}

export const ANIMATION_REGISTRY: Record<string, RegistryEntry> = {
  ...sampleRegistryEntries(),
  'calibration-pattern': {
    meta: {
      id: 'calibration-pattern',
      title: `Calibration Pattern ${DISPLAY_RES}`,
      subtitle: 'One-pixel border, RGB bars, and gradient',
      subject: 'test-pattern',
      durationSec: 3.0,
      defaultFps: 20,
      description: 'A one-pixel border, primary color bars, grayscale, and a frame counter.',
      testPurpose: 'Check panel offset, pixel alignment, and RGB color output.',
      tags: ['Hardware', `Offset ${DISPLAY_RES_FILE}`, 'RGB Bar', 'Calibration'],
      recommendedBg: '#0a0a0f',
    },
    render: drawDisplayCalibrationTest,
  },
};

/**
 * Render an individual frame to a canvas
 */
export function renderFrame(
  animationId: string,
  ctx: CanvasRenderingContext2D,
  frameIndex: number,
  totalFrames: number,
  timeSec: number,
  loopDurationSec: number,
  bgColor: string,
  displayShape: string = DEFAULT_DISPLAY_ID,
  customBannerText?: string,
  // false: le animazioni "con banner" non lo disegnano (lo gestisce il chiamante)
  showBanner = true
) {
  const item = ANIMATION_REGISTRY[animationId];
  if (!item) return;

  const width = DISPLAY_W;
  const height = DISPLAY_H;
  const progress = totalFrames > 1 ? frameIndex / totalFrames : 0;

  ctx.save();
  clipToDisplay(ctx, displayShape, width, height);

  item.render({
    ctx,
    width,
    height,
    progress,
    timeSec,
    loopDurationSec,
    frameIndex,
    totalFrames,
    bgColor,
    customBannerText: customBannerText ?? item.meta.bannerText,
    showBanner,
  });

  ctx.restore();
}

const RENDER_PROGRESS_SHARE = 0.7;
const MAX_PALETTE_SAMPLE_PIXELS = 600_000;

/**
 * Collect a strided subset of pixels from all frames so the global palette
 * reflects the whole animation without quantizing millions of pixels.
 */
function samplePixels(frames: Uint8ClampedArray[], pixelsPerFrame: number): Uint8Array {
  const step = Math.max(1, Math.ceil((frames.length * pixelsPerFrame) / MAX_PALETTE_SAMPLE_PIXELS));
  const perFrame = Math.ceil(pixelsPerFrame / step);
  const sample = new Uint8Array(frames.length * perFrame * 4);
  let o = 0;
  frames.forEach((rgba, f) => {
    // Shift the starting pixel per frame so the strides don't always skip the same pixels
    for (let p = f % step; p < pixelsPerFrame; p += step) {
      const i = p * 4;
      sample[o++] = rgba[i];
      sample[o++] = rgba[i + 1];
      sample[o++] = rgba[i + 2];
      sample[o++] = rgba[i + 3];
    }
  });
  return sample.subarray(0, o);
}

interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Smallest rectangle containing every pixel that differs from the previous frame
 * (null if the frames are identical).
 */
function changedRect(index: Uint8Array, prev: Uint8Array, width: number, height: number): FrameRect | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (index[row + x] !== prev[row + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        maxY = y;
      }
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Pixels of the rectangle, with the unchanged ones set to the transparent index
 */
function cropDiff(
  index: Uint8Array,
  prev: Uint8Array,
  rect: FrameRect,
  width: number,
  transparentIndex: number
): Uint8Array {
  const out = new Uint8Array(rect.w * rect.h);
  for (let y = 0; y < rect.h; y++) {
    const src = (rect.y + y) * width + rect.x;
    for (let x = 0; x < rect.w; x++) {
      const i = src + x;
      out[y * rect.w + x] = index[i] === prev[i] ? transparentIndex : index[i];
    }
  }
  return out;
}

/**
 * gifenc always writes frames at (0,0): patch the image descriptor, which follows
 * the 8-byte Graphic Control Extension, to place a sub-rectangle frame.
 */
function setFrameOffset(bytes: Uint8Array, frameStart: number, rect: FrameRect) {
  const descriptor = frameStart + 8;
  if (bytes[frameStart] !== 0x21 || bytes[descriptor] !== 0x2c) {
    throw new Error('Struttura frame GIF inattesa: impossibile impostare la posizione');
  }
  bytes[descriptor + 1] = rect.x & 0xff;
  bytes[descriptor + 2] = rect.x >> 8;
  bytes[descriptor + 3] = rect.y & 0xff;
  bytes[descriptor + 4] = rect.y >> 8;
}

/**
 * Generate a complete GIF blob (risoluzione della scheda) using gifenc
 */
export async function generateGif(
  animationId: string,
  options: Partial<GifExportOptions> = {},
  onProgress?: (progress: number) => void
): Promise<GeneratedGifResult> {
  const item = ANIMATION_REGISTRY[animationId];
  // Le foto di esempio della libreria seguono lo stesso percorso di una foto caricata
  const customImage =
    options.customImage ?? (item?.meta.imageUrl ? await loadSampleImage(item.meta.imageUrl) : undefined);
  if (!item && !customImage) {
    throw new Error(`Animation "${animationId}" not found`);
  }

  const defaultDuration = item ? item.meta.durationSec : 10.0;
  const defaultFps = item ? item.meta.defaultFps : 12;
  const defaultBg = item ? item.meta.recommendedBg : '#111827';

  const width = DISPLAY_W;
  const height = DISPLAY_H;
  const fps = options.fps ?? defaultFps;
  const durationSec = Math.min(Math.max(options.durationSec ?? defaultDuration, 1.0), 12.0);
  const colorCount = options.colorCount ?? 128;
  const bgColor = options.bgColor ?? defaultBg;
  const displayShape = options.displayShape ?? DEFAULT_DISPLAY_ID;
  const customBannerText = options.customBannerText ?? item?.meta.bannerText;
  // Senza indicazione esplicita il banner segue l'animazione (libreria) o la presenza di un testo
  const enableBanner = options.enableBanner ?? (Boolean(item?.meta.hasBanner) || Boolean(customBannerText));
  const imageEffect = options.imageEffect ?? 'none';
  const colorFilter = options.colorFilter ?? 'none';

  // Il font del banner deve essere caricato prima di disegnare i frame
  if (enableBanner) await ensureFontLoaded(bannerFont(options.bannerStyle ?? DEFAULT_BANNER_STYLE));
  if (animationId === 'calibration-pattern') await ensureFontLoaded(`10px ${FIRA_MONO_FAMILY}`);

  const totalFrames = Math.max(2, Math.round(fps * durationSec));
  const delayMs = Math.round(1000 / fps);
  const loopDurationSec = totalFrames / fps;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Impossibile ottenere il contesto 2D del canvas');

  // Pass 1: render every frame. The palette must be computed over the whole
  // animation, so encoding waits until all frames are available.
  const frames: Uint8ClampedArray[] = [];

  for (let f = 0; f < totalFrames; f++) {
    const timeSec = (f / fps);
    const progress = totalFrames > 1 ? f / totalFrames : 0;

    if (customImage) {
      ctx.save();
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, width, height);
      clipToDisplay(ctx, displayShape, width, height);

      // Aspect-fill / center-crop user image to the display size with optional pre-effect transform;
      // una GIF animata fornisce il frame giusto per l'istante corrente
      const source = options.animatedSource ? frameAt(options.animatedSource, timeSec) : customImage;
      const scale = Math.max(width / source.width, height / source.height);
      const x = (width - source.width * scale) / 2;
      const y = (height - source.height * scale) / 2;

      ctx.save();
      applyPreEffects(ctx, imageEffect, colorFilter, progress, width, height);
      ctx.drawImage(source, x, y, source.width * scale, source.height * scale);
      ctx.restore();

      applyPostEffects(ctx, imageEffect, colorFilter, progress, displayShape, width, height);

      if (enableBanner) {
        drawHighContrastSlowBanner(ctx, timeSec, loopDurationSec, customBannerText, options.bannerStyle);
      }
      ctx.restore();
    } else {
      ctx.save();
      applyPreEffects(ctx, imageEffect, colorFilter, progress, width, height);
      renderFrame(animationId, ctx, f, totalFrames, timeSec, loopDurationSec, bgColor, displayShape, customBannerText, false);
      ctx.restore();

      applyPostEffects(ctx, imageEffect, colorFilter, progress, displayShape, width, height);

      if (enableBanner) {
        drawHighContrastSlowBanner(ctx, timeSec, loopDurationSec, customBannerText, options.bannerStyle);
      }
    }

    frames.push(ctx.getImageData(0, 0, width, height).data);

    if (onProgress) {
      onProgress(((f + 1) / totalFrames) * RENDER_PROGRESS_SHARE);
      if (f % 4 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  }

  // hue-cycle shifts every color in every frame: one palette would have to span
  // the whole hue wheel and posterizes badly, so it keeps per-frame palettes and
  // full frames (nothing stays the same between frames anyway).
  const perFramePalette = imageEffect === 'hue-cycle';

  // Otherwise one global palette for the whole animation: static pixels map to
  // the same index in every frame, so colors no longer shimmer between frames.
  // The last slot is reserved as the transparent index used for frame diffs.
  const palette = perFramePalette ? [] : quantize(samplePixels(frames, width * height), colorCount - 1);
  const transparentIndex = palette.length;
  const globalPalette = [...palette, [0, 0, 0]];

  // Pass 2: encode. Pixels unchanged since the previous frame become
  // transparent (dispose=1 keeps what is already on screen) and each frame only
  // stores the rectangle around the changed pixels, so only the moving parts
  // (e.g. the banner) cost bytes, decode time and SPI time on the ESP32.
  // Consecutive identical frames are merged by extending the previous delay.
  const gif = GIFEncoder();
  let prevIndex: Uint8Array | null = null;
  let pending: {
    index: Uint8Array;
    rect: FrameRect;
    delay: number;
    transparent: boolean;
    palette?: number[][];
  } | null = null;
  let writtenFrames = 0;
  const fullRect: FrameRect = { x: 0, y: 0, w: width, h: height };

  const flushPending = () => {
    if (!pending) return;
    const frameStart = gif.bytesView().length;
    gif.writeFrame(pending.index, pending.rect.w, pending.rect.h, {
      palette: pending.palette ?? (writtenFrames === 0 ? globalPalette : undefined),
      delay: pending.delay,
      transparent: pending.transparent,
      transparentIndex,
      dispose: 1,
    });
    if (writtenFrames > 0) setFrameOffset(gif.bytesView(), frameStart, pending.rect);
    writtenFrames++;
    pending = null;
  };

  for (let f = 0; f < totalFrames; f++) {
    if (perFramePalette) {
      const framePalette = quantize(frames[f], colorCount);
      flushPending();
      pending = {
        index: applyPalette(frames[f], framePalette),
        rect: fullRect,
        delay: delayMs,
        transparent: false,
        palette: framePalette,
      };
    } else {
      const index = applyPalette(frames[f], palette);
      if (prevIndex) {
        const rect = changedRect(index, prevIndex, width, height);
        if (!rect && pending) {
          pending.delay += delayMs;
        } else if (rect) {
          flushPending();
          pending = {
            index: cropDiff(index, prevIndex, rect, width, transparentIndex),
            rect,
            delay: delayMs,
            transparent: true,
          };
        }
      } else {
        pending = { index, rect: fullRect, delay: delayMs, transparent: false };
      }
      prevIndex = index;
    }

    if (onProgress) {
      onProgress(RENDER_PROGRESS_SHARE + ((f + 1) / totalFrames) * (1 - RENDER_PROGRESS_SHARE));
      if (f % 8 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  }
  flushPending();

  gif.finish();
  const bytes = gif.bytes();
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'image/gif' });
  const dataUrl = URL.createObjectURL(blob);

  return {
    blob,
    dataUrl,
    sizeBytes: bytes.byteLength,
    frameCount: totalFrames,
    durationSec,
    fps,
    width,
    height,
  };
}

export function frameToRGB565Array(
  animationId: string,
  frameIndex = 0,
  bgColor = '#111827'
): { cCode: string; totalBytes: number } {
  const width = DISPLAY_W;
  const height = DISPLAY_H;
  const pixels = width * height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const loopDurationSec = ANIMATION_REGISTRY[animationId]?.meta.durationSec ?? 10;
  renderFrame(animationId, ctx, frameIndex, 30, 0, loopDurationSec, bgColor);
  const imgData = ctx.getImageData(0, 0, width, height).data;

  const hexLines: string[] = [];
  let line = '  ';

  for (let i = 0; i < imgData.length; i += 4) {
    const r = imgData[i];
    const g = imgData[i + 1];
    const b = imgData[i + 2];

    const rgb565 = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
    const hex = '0x' + rgb565.toString(16).padStart(4, '0').toUpperCase();

    line += hex + ', ';
    if ((i / 4 + 1) % 12 === 0) {
      hexLines.push(line.trim());
      line = '  ';
    }
  }
  if (line.trim().length > 0) hexLines.push(line.trim());

  const varName = animationId.replace(/[^a-zA-Z0-9]/g, '_') + `_frame0_${DISPLAY_RES_FILE}`;
  const cCode = `// Generated for ${DISPLAY_RES_FILE} TFT
// Format: 16-bit RGB565 (${DISPLAY_RES_FILE} pixels = ${pixels.toLocaleString('en-US')} uint16_t = ${(pixels * 2).toLocaleString('en-US')} bytes)
#include <pgmspace.h>

const uint16_t ${varName}[${pixels}] PROGMEM = {
${hexLines.slice(0, 24).join('\n')}
  // ... [truncated for display, ${pixels} total pixels]
};
`;

  return { cCode, totalBytes: pixels * 2 };
}
