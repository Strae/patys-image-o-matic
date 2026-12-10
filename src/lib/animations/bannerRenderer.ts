// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { FIRA_MONO_FAMILY } from '../bannerFonts';
import { BannerStyle } from '../../types';
import { DISPLAY_H, DISPLAY_W } from '../target';

export const DEFAULT_BANNER_STYLE: BannerStyle = {
  position: 'top',
  backgroundColor: '#000000',
  textColor: '#ffffff',
  borderColor: '#f59e0b',
  borderWidth: 1.5,
  direction: 'rtl',
  fontSize: 12,
  fontWeight: 700,
  fontFamily: FIRA_MONO_FAMILY,
};

const BANNER_END_MARGIN_SEC = 0.25;
const DEFAULT_TICKER_TEXT =
  '• PIM • TEMP: 22.4°C • HUMIDITY: 48% • SD OK • WI-FI CONNECTED •';

export function bannerFont(style: BannerStyle): string {
  return `${style.fontWeight} ${style.fontSize}px ${style.fontFamily}`;
}

/** Altezza della striscia: proporzionale al font (28px con il font da 12px) */
export function getBannerHeight(style: BannerStyle = DEFAULT_BANNER_STYLE): number {
  return Math.round(style.fontSize * 1.75 + 7);
}

// Il testo entra da un bordo ed esce del tutto da quello opposto entro la durata
// del loop meno il margine finale: la velocita dipende da lunghezza testo e durata.
function bannerScrollDurationSec(loopDurationSec: number): number {
  return Math.max(loopDurationSec - BANNER_END_MARGIN_SEC, 0.1);
}

let measureCtx: CanvasRenderingContext2D | null = null;

/**
 * Velocita di scorrimento (px/s) necessaria per mostrare tutto il testo in un loop
 */
export function getBannerScrollSpeed(
  customText: string | undefined,
  loopDurationSec: number,
  style: BannerStyle = DEFAULT_BANNER_STYLE
): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return 0;
  measureCtx.font = bannerFont(style);
  const textWidth = measureCtx.measureText((customText || DEFAULT_TICKER_TEXT).trim()).width;
  return (DISPLAY_W + textWidth) / bannerScrollDurationSec(loopDurationSec);
}

/**
 * Banner orizzontale (in alto o in basso)
 * Unica parte in movimento: il testo attraversa la striscia una volta per loop,
 * poi il banner resta vuoto per 250ms prima che il loop riparta
 */
export function drawHighContrastSlowBanner(
  ctx: CanvasRenderingContext2D,
  timeSec: number,
  loopDurationSec: number,
  customText?: string,
  style: BannerStyle = DEFAULT_BANNER_STYLE
) {
  const bannerHeight = getBannerHeight(style);
  const top = style.position === 'top' ? 0 : DISPLAY_H - bannerHeight;
  const tickerText = (customText || DEFAULT_TICKER_TEXT).trim();

  ctx.save();

  ctx.fillStyle = style.backgroundColor;
  ctx.fillRect(0, top, DISPLAY_W, bannerHeight);

  // Bordo sul lato rivolto verso la foto
  if (style.borderWidth > 0) {
    ctx.fillStyle = style.borderColor;
    const borderY = style.position === 'top' ? bannerHeight - style.borderWidth : top;
    ctx.fillRect(0, borderY, DISPLAY_W, style.borderWidth);
  }

  ctx.font = bannerFont(style);
  const textWidth = ctx.measureText(tickerText).width;

  // rtl: da x = DISPLAY_W (fuori a destra) a x = -textWidth (fuori a sinistra); ltr al contrario
  const scrollProgress = timeSec / bannerScrollDurationSec(loopDurationSec);
  const travel = scrollProgress * (DISPLAY_W + textWidth);
  const x = style.direction === 'rtl' ? DISPLAY_W - travel : -textWidth + travel;

  // Clip all'interno del banner (bordo escluso) per non sporcare la foto
  const textAreaTop = style.position === 'top' ? top : top + style.borderWidth;
  const textAreaHeight = bannerHeight - style.borderWidth;
  ctx.beginPath();
  ctx.rect(0, textAreaTop, DISPLAY_W, textAreaHeight);
  ctx.clip();

  if (x > -textWidth && x < DISPLAY_W) {
    ctx.textBaseline = 'middle';
    ctx.fillStyle = style.textColor;
    ctx.fillText(tickerText, x, textAreaTop + textAreaHeight / 2);
  }

  ctx.restore();
}
