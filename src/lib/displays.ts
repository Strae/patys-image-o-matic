// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

// Forme display configurabili: config/displays.json nella root del progetto.
// Ogni voce ha una geometria (square | circle | rounded) sulla tela della scheda scelta in
// fase di compilazione (DISPLAY_W x DISPLAY_H, vedi target.ts).
import displayConfig from '../../config/displays.json';
import { DISPLAY_H, DISPLAY_W } from './target';

export type DisplayGeometry = 'square' | 'circle' | 'rounded';

export interface DisplayConfig {
  id: string;
  label: string;
  controller?: string;
  description?: string;
  shape: DisplayGeometry;
  cornerRadius: number; // px per un lato corto di 240 (si scala con la risoluzione), solo per "rounded"
}

const GEOMETRIES: DisplayGeometry[] = ['square', 'circle', 'rounded'];
const FALLBACK_DISPLAY: DisplayConfig = { id: 'square', label: 'Full screen', shape: 'square', cornerRadius: 0 };

function parseDisplays(raw: unknown): DisplayConfig[] {
  const list = (raw as { displays?: unknown })?.displays;
  if (!Array.isArray(list)) return [];
  const displays: DisplayConfig[] = [];
  for (const entry of list) {
    const e = entry as Record<string, unknown>;
    const shape = e.shape as DisplayGeometry;
    if (typeof e.id !== 'string' || typeof e.label !== 'string' || !GEOMETRIES.includes(shape)) {
      console.warn('config/displays.json: ignoring an invalid display shape:', entry);
      continue;
    }
    if (displays.some((d) => d.id === e.id)) {
      console.warn(`config/displays.json: id duplicato "${e.id}", ignorato`);
      continue;
    }
    displays.push({
      id: e.id,
      label: e.label,
      controller: typeof e.controller === 'string' ? e.controller : undefined,
      description: typeof e.description === 'string' ? e.description : undefined,
      shape,
      cornerRadius: shape === 'rounded' ? Math.min(Math.max(Number(e.cornerRadius) || 0, 0), 120) : 0,
    });
  }
  return displays;
}

const parsed = parseDisplays(displayConfig);

export const DISPLAYS: DisplayConfig[] = parsed.length ? parsed : [FALLBACK_DISPLAY];

const configuredDefault = (displayConfig as { defaultDisplay?: unknown }).defaultDisplay;
export const DEFAULT_DISPLAY_ID: string =
  DISPLAYS.find((d) => d.id === configuredDefault)?.id ?? DISPLAYS[0].id;

export function getDisplay(id: string | undefined): DisplayConfig {
  return DISPLAYS.find((d) => d.id === id) ?? DISPLAYS.find((d) => d.id === DEFAULT_DISPLAY_ID)!;
}

/** Raggio degli angoli in px per un display width x height (la config e riferita a 240 px di lato corto) */
function scaledCornerRadius(display: DisplayConfig, width: number, height: number): number {
  return (display.cornerRadius * Math.min(width, height)) / 240;
}

/** Traccia il contorno visibile del display (da usare con clip() o stroke()) */
export function traceDisplayPath(
  ctx: CanvasRenderingContext2D,
  display: DisplayConfig,
  width = DISPLAY_W,
  height = DISPLAY_H
) {
  ctx.beginPath();
  if (display.shape === 'circle') {
    ctx.arc(width / 2, height / 2, Math.min(width, height) / 2, 0, Math.PI * 2);
  } else if (display.shape === 'rounded') {
    ctx.roundRect(0, 0, width, height, scaledCornerRadius(display, width, height));
  } else {
    ctx.rect(0, 0, width, height);
  }
}

/** Limita il disegno all'area visibile del display (nessun effetto per i display quadrati) */
export function clipToDisplay(
  ctx: CanvasRenderingContext2D,
  displayId: string | undefined,
  width = DISPLAY_W,
  height = DISPLAY_H
) {
  const display = getDisplay(displayId);
  if (display.shape === 'square') return;
  traceDisplayPath(ctx, display, width, height);
  ctx.clip();
}

/**
 * Punto a frazione t (0..1) del perimetro del display, rientrato di inset pixel,
 * in senso orario partendo dall'alto (per effetti che seguono il bordo)
 */
export function pointOnDisplayEdge(
  display: DisplayConfig,
  t: number,
  inset: number,
  width = DISPLAY_W,
  height = DISPLAY_H
): [number, number] {
  if (display.shape === 'circle') {
    const angle = t * Math.PI * 2 - Math.PI / 2;
    const r = Math.min(width, height) / 2 - inset;
    return [width / 2 + Math.cos(angle) * r, height / 2 + Math.sin(angle) * r];
  }
  // Rettangolo (eventualmente con angoli arrotondati) rientrato di inset
  const x0 = inset;
  const y0 = inset;
  const w = width - inset * 2;
  const h = height - inset * 2;
  const r = display.shape === 'rounded' ? Math.max(scaledCornerRadius(display, width, height) - inset, 0) : 0;
  const straightW = w - 2 * r;
  const straightH = h - 2 * r;
  const arc = (Math.PI / 2) * r;
  const segments: { length: number; at: (d: number) => [number, number] }[] = [
    { length: straightW, at: (d) => [x0 + r + d, y0] },
    { length: arc, at: (d) => corner(x0 + w - r, y0 + r, -Math.PI / 2 + d / Math.max(r, 1e-6)) },
    { length: straightH, at: (d) => [x0 + w, y0 + r + d] },
    { length: arc, at: (d) => corner(x0 + w - r, y0 + h - r, d / Math.max(r, 1e-6)) },
    { length: straightW, at: (d) => [x0 + w - r - d, y0 + h] },
    { length: arc, at: (d) => corner(x0 + r, y0 + h - r, Math.PI / 2 + d / Math.max(r, 1e-6)) },
    { length: straightH, at: (d) => [x0, y0 + h - r - d] },
    { length: arc, at: (d) => corner(x0 + r, y0 + r, Math.PI + d / Math.max(r, 1e-6)) },
  ];
  function corner(cx: number, cy: number, angle: number): [number, number] {
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  }
  const total = segments.reduce((sum, s) => sum + s.length, 0);
  let distance = (((t % 1) + 1) % 1) * total;
  for (const segment of segments) {
    if (distance <= segment.length) return segment.at(distance);
    distance -= segment.length;
  }
  return [x0 + r, y0];
}

/**
 * Stile CSS del contorno per le anteprime (frame del simulatore, preview dello Studio);
 * renderedSize e il lato corto dell'anteprima a schermo, in px
 */
export function displayBorderRadius(display: DisplayConfig, renderedSize: number): string {
  if (display.shape === 'circle') return '9999px';
  if (display.shape === 'rounded') return `${(display.cornerRadius / 240) * renderedSize}px`;
  return '0px';
}
