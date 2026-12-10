// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { ColorFilter, DisplayId, ImageMotionEffect } from '../types';
import { getDisplay, pointOnDisplayEdge } from './displays';
import { DISPLAY_H, DISPLAY_W } from './target';

export interface EffectMeta {
  id: ImageMotionEffect;
  name: string;
  tag: string;
  description: string;
}

export const EFFECT_OPTIONS: EffectMeta[] = [
  {
    id: 'none',
    name: 'None (still image)',
    tag: 'Still',
    description: 'Keeps the original image still.',
  },
  {
    id: 'zoom',
    name: 'Zoom In / Out',
    tag: 'Ken Burns',
    description: 'Zooms smoothly from 1× to 1.22×.',
  },
  {
    id: 'swirl',
    name: 'Sway',
    tag: 'Rotation',
    description: 'Sways by up to 7° and zooms to keep the canvas filled.',
  },
  {
    id: 'pixelate',
    name: 'Retro Pixelation',
    tag: '8-Bit IoT',
    description: 'Cycles between 1 px and 10 px mosaic blocks.',
  },
  {
    id: 'hue-cycle',
    name: 'Hue Cycle',
    tag: 'RGB gamut',
    description: 'Cycles through the full hue range.',
  },
  {
    id: 'glitch-rgb',
    name: 'Glitch / RGB Shift',
    tag: 'Cyberpunk',
    description: 'Offsets RGB channels and adds horizontal scan lines.',
  },
  {
    id: 'pan-float',
    name: 'Drift',
    tag: 'Drift',
    description: 'Drifts horizontally and vertically in a continuous loop.',
  },
  // Effetti leggeri: muovono solo pochi pixel o animano solo l'inizio del loop
  {
    id: 'snow',
    name: 'Snow',
    tag: 'Lightweight',
    description: 'Snowflakes fall slowly across the image.',
  },
  {
    id: 'hearts',
    name: 'Hearts',
    tag: 'Lightweight',
    description: 'Small hearts drift upward.',
  },
  {
    id: 'sparkle',
    name: 'Sparkles',
    tag: 'Lightweight',
    description: 'Stars flash at scattered points.',
  },
  {
    id: 'border-lights',
    name: 'Border Lights',
    tag: 'Lightweight',
    description: 'Colored lights travel along the display edge.',
  },
  {
    id: 'shine',
    name: 'Light Sweep',
    tag: 'Medium',
    description: 'A stripe of light sweeps diagonally once per loop.',
  },
  {
    id: 'reveal-pixel',
    name: 'Pixel Reveal',
    tag: 'Lightweight',
    description: 'A blocky mosaic sharpens over the first few frames.',
  },
  {
    id: 'wipe-reveal',
    name: 'Wipe Reveal',
    tag: 'Lightweight',
    description: 'Reveals the image from left to right in the first second.',
  },
];

export interface ColorFilterMeta {
  id: ColorFilter;
  name: string;
  description: string;
}

// Filtri statici: cambiano i colori ma non aggiungono movimento (peso quasi invariato)
export const COLOR_FILTER_OPTIONS: ColorFilterMeta[] = [
  { id: 'none', name: 'Original', description: 'Uses the original colors.' },
  { id: 'bw', name: 'Black and White', description: 'High-contrast grayscale.' },
  { id: 'sepia', name: 'Sepia', description: 'Warm brown tones.' },
  { id: 'vivid', name: 'Vivid', description: 'Higher contrast and saturation.' },
  { id: 'warm', name: 'Warm', description: 'Warm orange cast.' },
  { id: 'cool', name: 'Cool', description: 'Cool blue cast.' },
  { id: 'vintage', name: 'Vintage', description: 'Muted colors and darker edges.' },
  { id: 'clarendon', name: 'Clarendon', description: 'Cool shadows and bright highlights.' },
  { id: 'gingham', name: 'Gingham', description: 'Faded colors with a lavender tint.' },
  { id: 'juno', name: 'Juno', description: 'Warm, saturated colors and bright skin tones.' },
  { id: 'lark', name: 'Lark', description: 'Bright image with slightly muted colors.' },
  { id: 'valencia', name: 'Valencia', description: 'Warm, faded film tones.' },
  { id: 'xpro2', name: 'X-Pro II', description: 'Strong contrast, saturated colors, and a vignette.' },
  { id: 'lofi', name: 'Lo-Fi', description: 'High saturation and contrast with deep shadows.' },
  { id: 'nashville', name: 'Nashville', description: 'A pink-peach tint with a retro look.' },
  { id: 'retro1977', name: '1977', description: 'A bright pink tint inspired by instant film.' },
  { id: 'hudson', name: 'Hudson', description: 'Cool highlights and a blue vignette.' },
];

interface OverlayLayer {
  blend: GlobalCompositeOperation;
  color?: string; // tinta uniforme
  vignette?: [string, string]; // radiale: [centro, bordi]
}

interface FilterRecipe {
  css?: string; // ctx.filter applicato mentre si disegna l'immagine
  layers?: OverlayLayer[]; // livelli disegnati sopra l'immagine
}

const FILTER_RECIPES: Partial<Record<ColorFilter, FilterRecipe>> = {
  bw: { css: 'grayscale(1) contrast(1.1)' },
  sepia: { css: 'sepia(0.85) contrast(1.05)' },
  vivid: { css: 'saturate(1.6) contrast(1.1)' },
  warm: { layers: [{ blend: 'soft-light', color: 'rgba(255, 140, 40, 0.35)' }] },
  cool: { layers: [{ blend: 'soft-light', color: 'rgba(60, 140, 255, 0.35)' }] },
  vintage: {
    css: 'sepia(0.35) saturate(0.8) contrast(0.92) brightness(1.05)',
    layers: [{ blend: 'source-over', vignette: ['rgba(0, 0, 0, 0)', 'rgba(20, 10, 0, 0.55)'] }],
  },
  clarendon: {
    css: 'contrast(1.2) saturate(1.35)',
    layers: [{ blend: 'overlay', color: 'rgba(127, 187, 227, 0.25)' }],
  },
  gingham: {
    css: 'brightness(1.05) hue-rotate(-10deg) contrast(0.9)',
    layers: [{ blend: 'soft-light', color: 'rgba(230, 230, 250, 0.6)' }],
  },
  juno: {
    css: 'saturate(1.35) contrast(1.12) brightness(1.05)',
    layers: [{ blend: 'soft-light', color: 'rgba(255, 190, 110, 0.3)' }],
  },
  lark: {
    css: 'brightness(1.1) contrast(0.92) saturate(0.85)',
    layers: [{ blend: 'soft-light', color: 'rgba(200, 225, 255, 0.3)' }],
  },
  valencia: {
    css: 'contrast(1.08) brightness(1.08) sepia(0.15)',
    layers: [{ blend: 'soft-light', color: 'rgba(250, 200, 160, 0.4)' }],
  },
  xpro2: {
    css: 'contrast(1.3) saturate(1.3) sepia(0.2)',
    layers: [{ blend: 'multiply', vignette: ['rgba(230, 231, 224, 0)', 'rgba(43, 42, 161, 0.6)'] }],
  },
  lofi: {
    css: 'saturate(1.2) contrast(1.5)',
    layers: [{ blend: 'multiply', vignette: ['rgba(255, 255, 255, 0)', 'rgba(34, 34, 34, 0.8)'] }],
  },
  nashville: {
    css: 'sepia(0.2) contrast(1.2) brightness(1.05) saturate(1.2)',
    layers: [
      { blend: 'soft-light', color: 'rgba(247, 176, 153, 0.5)' },
      { blend: 'lighten', color: 'rgba(0, 70, 150, 0.15)' },
    ],
  },
  retro1977: {
    css: 'contrast(1.1) brightness(1.1) saturate(1.3)',
    layers: [{ blend: 'screen', color: 'rgba(243, 106, 188, 0.25)' }],
  },
  hudson: {
    css: 'brightness(1.15) contrast(0.92) saturate(1.1)',
    layers: [{ blend: 'multiply', vignette: ['rgba(166, 177, 255, 0.35)', 'rgba(52, 46, 180, 0.55)'] }],
  },
};

let pixelateCanvas: HTMLCanvasElement | null = null;
let pixelateCtx: CanvasRenderingContext2D | null = null;

function getPixelateCanvas() {
  if (!pixelateCanvas && typeof document !== 'undefined') {
    pixelateCanvas = document.createElement('canvas');
    pixelateCtx = pixelateCanvas.getContext('2d', { willReadFrequently: true });
  }
  return { canvas: pixelateCanvas, ctx: pixelateCtx };
}

/**
 * Applies geometric / filter pre-transform before drawing image onto the display canvas
 * (spostamenti in px definiti per 240 px di lato: si scalano con la risoluzione)
 */
export function applyPreEffectTransform(
  ctx: CanvasRenderingContext2D,
  effect: ImageMotionEffect,
  progress: number,
  width = DISPLAY_W,
  height = DISPLAY_H
) {
  if (!effect || effect === 'none') return;
  const centerX = width / 2;
  const centerY = height / 2;

  const cycleProgress = (progress % 1 + 1) % 1;

  switch (effect) {
    case 'zoom': {
      // Smooth sinusoidal zoom in and out: 1.0 to 1.22
      const zoom = 1.0 + 0.22 * ((Math.sin(cycleProgress * Math.PI * 2 - Math.PI / 2) + 1) / 2);
      ctx.translate(centerX, centerY);
      ctx.scale(zoom, zoom);
      ctx.translate(-centerX, -centerY);
      break;
    }
    case 'swirl': {
      // Pendulum harmonic twist: ~ -6.5° to +6.5°
      const angle = Math.sin(cycleProgress * Math.PI * 2) * 0.12;
      ctx.translate(centerX, centerY);
      ctx.scale(1.15, 1.15); // compensate to prevent black borders during rotation
      ctx.rotate(angle);
      ctx.translate(-centerX, -centerY);
      break;
    }
    case 'pan-float': {
      // Floating sinusoidal motion
      const dx = Math.sin(cycleProgress * Math.PI * 2) * 12 * (width / 240);
      const dy = Math.cos(cycleProgress * Math.PI * 2) * 8 * (height / 240);
      ctx.translate(centerX, centerY);
      ctx.scale(1.12, 1.12); // prevent boundary gaps
      ctx.translate(-centerX + dx, -centerY + dy);
      break;
    }
    case 'hue-cycle': {
      const deg = Math.round(cycleProgress * 360);
      ctx.filter = `hue-rotate(${deg}deg) saturate(125%)`;
      break;
    }
    case 'glitch-rgb': {
      const shift = Math.sin(cycleProgress * Math.PI * 6);
      if (Math.abs(shift) > 0.6) {
        ctx.filter = 'contrast(130%) saturate(140%)';
      }
      break;
    }
    default:
      break;
  }
}

/**
 * Applies post-processing effect (e.g. Pixelate mosaic or RGB glitch scanlines)
 */
function applyPixelate(ctx: CanvasRenderingContext2D, pixelSize: number, width: number, height: number) {
  if (pixelSize <= 1) return;
  const { canvas: pCanvas, ctx: pCtx } = getPixelateCanvas();
  if (!pCanvas || !pCtx) return;

  const sw = Math.max(2, Math.floor(width / pixelSize));
  const sh = Math.max(2, Math.floor(height / pixelSize));

  pCanvas.width = sw;
  pCanvas.height = sh;

  // Draw downsampled
  pCtx.imageSmoothingEnabled = false;
  pCtx.drawImage(ctx.canvas, 0, 0, width, height, 0, 0, sw, sh);

  // Re-draw pixelated over canvas
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(pCanvas, 0, 0, sw, sh, 0, 0, width, height);
  ctx.restore();
}

export function applyPostEffect(
  ctx: CanvasRenderingContext2D,
  effect: ImageMotionEffect,
  progress: number,
  width = DISPLAY_W,
  height = DISPLAY_H,
  shape?: DisplayId
) {
  if (!effect || effect === 'none') return;

  const cycleProgress = (progress % 1 + 1) % 1;

  if (effect === 'pixelate') {
    // Pulse pixel size between 1 and 12
    const factor = (Math.sin(cycleProgress * Math.PI * 2 - Math.PI / 2) + 1) / 2;
    applyPixelate(ctx, Math.max(1, Math.round(1 + factor * 11)), width, height);
  } else if (effect === 'reveal-pixel') {
    // Mosaico che si mette a fuoco a scatti nel primo 35% del loop, poi foto nitida ferma
    const steps = [24, 16, 12, 8, 6, 4, 3, 2];
    const phase = cycleProgress / 0.35;
    if (phase < 1) applyPixelate(ctx, steps[Math.floor(phase * steps.length)], width, height);
  } else if (effect === 'wipe-reveal') {
    // Tendina nel primo 25% del loop: la parte non ancora scoperta resta nera
    const phase = cycleProgress / 0.25;
    if (phase < 1) {
      const eased = 1 - Math.pow(1 - phase, 2);
      const revealX = Math.round(eased * width);
      ctx.fillStyle = '#000000';
      ctx.fillRect(revealX, 0, width - revealX, height);
    }
  } else if (effect === 'snow') {
    drawSnow(ctx, cycleProgress, width, height);
  } else if (effect === 'hearts') {
    drawHearts(ctx, cycleProgress, width, height);
  } else if (effect === 'sparkle') {
    drawSparkles(ctx, cycleProgress, width, height);
  } else if (effect === 'border-lights') {
    drawBorderLights(ctx, cycleProgress, width, height, shape);
  } else if (effect === 'shine') {
    drawShine(ctx, cycleProgress, width, height);
  } else if (effect === 'glitch-rgb') {
    // Retro RGB jitter lines on peak frames
    const jitter = Math.sin(cycleProgress * Math.PI * 8);
    if (Math.abs(jitter) > 0.75) {
      ctx.save();
      const sliceY = Math.floor(cycleProgress * 180) % height;
      const sliceH = 14;
      const offsetX = jitter > 0 ? 4 : -4;
      ctx.drawImage(ctx.canvas, 0, sliceY, width, sliceH, offsetX, sliceY, width, sliceH);

      // Subtle cyan/magenta tint line
      ctx.fillStyle = jitter > 0 ? 'rgba(0, 255, 255, 0.2)' : 'rgba(255, 0, 128, 0.2)';
      ctx.fillRect(0, sliceY, width, sliceH);
      ctx.restore();
    }
  }
}

/**
 * Effetti e filtri colore insieme, prima di disegnare l'immagine
 */
export function applyPreEffects(
  ctx: CanvasRenderingContext2D,
  effect: ImageMotionEffect,
  colorFilter: ColorFilter,
  progress: number,
  width = DISPLAY_W,
  height = DISPLAY_H
) {
  applyPreEffectTransform(ctx, effect, progress, width, height);
  const css = FILTER_RECIPES[colorFilter]?.css;
  if (css) ctx.filter = ctx.filter && ctx.filter !== 'none' ? `${ctx.filter} ${css}` : css;
}

/**
 * Effetti e filtri colore insieme, dopo aver disegnato l'immagine (prima del banner).
 * Le dominanti di colore vanno sotto le particelle, che restano di colore pieno.
 */
export function applyPostEffects(
  ctx: CanvasRenderingContext2D,
  effect: ImageMotionEffect,
  colorFilter: ColorFilter,
  progress: number,
  shape?: DisplayId,
  width = DISPLAY_W,
  height = DISPLAY_H
) {
  applyColorOverlay(ctx, colorFilter, width, height);
  applyPostEffect(ctx, effect, progress, width, height, shape);
}

function applyColorOverlay(ctx: CanvasRenderingContext2D, colorFilter: ColorFilter, width: number, height: number) {
  const layers = FILTER_RECIPES[colorFilter]?.layers;
  if (!layers) return;
  for (const layer of layers) {
    ctx.save();
    ctx.globalCompositeOperation = layer.blend;
    if (layer.vignette) {
      const gradient = ctx.createRadialGradient(width / 2, height / 2, width * 0.3, width / 2, height / 2, width * 0.72);
      gradient.addColorStop(0, layer.vignette[0]);
      gradient.addColorStop(1, layer.vignette[1]);
      ctx.fillStyle = gradient;
    } else {
      ctx.fillStyle = layer.color ?? 'transparent';
    }
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

// ============================================================================
// Particelle: posizioni deterministiche (seed fisso) e moto periodico sul loop,
// cosi l'ultimo frame si raccorda al primo senza salti.
// ============================================================================

function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Particle {
  x: number; // 0..1
  offset: number; // 0..1, sfasamento sul loop
  laps: number; // giri interi per loop (garantisce il loop continuo)
  size: number;
  sway: number; // ampiezza oscillazione orizzontale in px
  swayLaps: number;
}

const particleCache = new Map<string, Particle[]>();

function particles(key: string, count: number, seed: number, minSize: number, maxSize: number): Particle[] {
  const cached = particleCache.get(key);
  if (cached) return cached;
  const rand = seededRandom(seed);
  const list = Array.from({ length: count }, () => ({
    x: rand(),
    offset: rand(),
    laps: 1 + Math.floor(rand() * 2),
    size: minSize + rand() * (maxSize - minSize),
    sway: 2 + rand() * 6,
    swayLaps: 1 + Math.floor(rand() * 3),
  }));
  particleCache.set(key, list);
  return list;
}

// Il numero di particelle segue l'area del display (30 fiocchi per 240x240), cosi la
// densita resta la stessa su qualsiasi risoluzione
function scaledCount(base: number, width: number, height: number): number {
  return Math.max(1, Math.round((base * width * height) / (240 * 240)));
}

// Le particelle sono disegnate nitide (pixel-art) su coordinate intere: spostandosi
// cambiano solo i pixel di bordo, mentre l'antialiasing farebbe cambiare ogni frame
// tutta la sagoma e la foto attorno, gonfiando la GIF.

function drawSnow(ctx: CanvasRenderingContext2D, progress: number, width: number, height: number) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  for (const p of particles(`snow-${width}x${height}`, scaledCount(30, width, height), 7, 0, 1)) {
    const fall = (progress * p.laps + p.offset) % 1;
    const y = Math.round(-4 + fall * (height + 8));
    const x = Math.round(p.x * width + Math.sin((progress * p.swayLaps + p.offset) * Math.PI * 2) * p.sway);
    if (p.size < 0.5) {
      ctx.fillRect(x, y, 2, 2);
    } else {
      // Fiocco a croce 3x3 (o 5x5 per quelli piu vicini)
      const arm = p.size > 0.8 ? 2 : 1;
      ctx.fillRect(x - arm, y, arm * 2 + 1, 1);
      ctx.fillRect(x, y - arm, 1, arm * 2 + 1);
    }
  }
  ctx.restore();
}

// Cuore 7x6 in pixel-art
const HEART_SPRITE = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];

function drawHeartSprite(ctx: CanvasRenderingContext2D, left: number, top: number, scale: number) {
  HEART_SPRITE.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === 'X') ctx.fillRect(left + x * scale, top + y * scale, scale, scale);
    }
  });
}

function drawHearts(ctx: CanvasRenderingContext2D, progress: number, width: number, height: number) {
  const colors = ['#ff4d6d', '#ff8fab', '#e11d48'];
  ctx.save();
  particles(`hearts-${width}x${height}`, scaledCount(9, width, height), 21, 0, 1).forEach((p, i) => {
    const scale = p.size > 0.55 ? 2 : 1;
    const rise = (progress * p.laps + p.offset) % 1;
    const y = Math.round(height + 2 - rise * (height + 6 + 6 * scale));
    const x = Math.round(8 + p.x * (width - 24) + Math.sin((progress * p.swayLaps + p.offset) * Math.PI * 2) * p.sway);
    ctx.fillStyle = colors[i % colors.length];
    drawHeartSprite(ctx, x, y, scale);
  });
  ctx.restore();
}

function drawSparkles(ctx: CanvasRenderingContext2D, progress: number, width: number, height: number) {
  ctx.save();
  ctx.fillStyle = '#fff8d6';
  particles(`sparkle-${width}x${height}`, scaledCount(14, width, height), 99, 0, 1).forEach((p, i) => {
    const rand = seededRandom(1000 + i);
    const x = Math.round(12 + p.x * (width - 24));
    const y = Math.round(12 + rand() * (height - 24));
    // Intensita a 4 livelli: tra un livello e l'altro i frame restano identici
    const wave = Math.max(0, Math.sin((progress * (p.swayLaps + 1) + p.offset) * Math.PI * 2));
    const level = Math.floor(wave * 4);
    if (level === 0) return;
    const arm = level + (p.size > 0.5 ? 1 : 0);
    // Stella a 4 punte: croce nitida con centro piu spesso
    ctx.fillRect(x - arm, y, arm * 2 + 1, 1);
    ctx.fillRect(x, y - arm, 1, arm * 2 + 1);
    if (level >= 2) ctx.fillRect(x - 1, y - 1, 3, 3);
  });
  ctx.restore();
}

function drawBorderLights(
  ctx: CanvasRenderingContext2D,
  progress: number,
  width: number,
  height: number,
  shape?: DisplayId
) {
  const colors = ['#facc15', '#f43f5e', '#22d3ee'];
  const count = 30; // multiplo di colors.length: il ciclo dei colori si chiude sul loop
  const chaseSteps = 24; // passi di inseguimento per loop (multiplo di colors.length)
  const step = Math.floor(progress * chaseSteps);
  const inset = 6;

  const display = getDisplay(shape);

  ctx.save();
  for (let i = 0; i < count; i++) {
    // Lucine distribuite lungo il bordo del display configurato (quadrato, cerchio, angoli arrotondati)
    const [x, y] = pointOnDisplayEdge(display, i / count, inset, width, height);
    const lit = (i + step) % colors.length === 0;
    ctx.fillStyle = lit ? colors[(i + step) % 2 === 0 ? 0 : 1] : 'rgba(30, 30, 30, 0.85)';
    ctx.beginPath();
    ctx.arc(x, y, lit ? 3.2 : 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawShine(ctx: CanvasRenderingContext2D, progress: number, width: number, height: number) {
  // Attraversa la foto nel primo 22% del loop, poi la foto resta ferma
  const phase = progress / 0.22;
  if (phase >= 1) return;
  const bandWidth = 55;
  const travel = width + height + bandWidth * 2;
  const pos = -bandWidth + phase * travel; // posizione lungo la diagonale x + y

  ctx.save();
  const gradient = ctx.createLinearGradient(pos - bandWidth, 0, pos + bandWidth, 0);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0)');
  gradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.38)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  // Inclinazione: la banda e verticale nello spazio trasformato
  ctx.setTransform(1, 0, -0.5, 1, height * 0.25, 0);
  ctx.fillStyle = gradient;
  ctx.fillRect(pos - bandWidth, 0, bandWidth * 2, height);
  ctx.restore();
}
