// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

// Vite sets these values from the display profile.
export const DISPLAY_W: number = __DISPLAY_W__;
export const DISPLAY_H: number = __DISPLAY_H__;
/** Board label from the display profile. */
export const DISPLAY_DESCRIPTION: string = __DISPLAY_DESCRIPTION__;

export const APP_NAME = "Paty's Image-o-Matic";

/** "320×480", for on-screen text */
export const DISPLAY_RES = `${DISPLAY_W}×${DISPLAY_H}`;
/** "320x480", for filenames */
export const DISPLAY_RES_FILE = `${DISPLAY_W}x${DISPLAY_H}`;
/** Display resolution and board label. */
export const APP_SUBTITLE = `[${DISPLAY_RES} - ${DISPLAY_DESCRIPTION}]`;
export const APP_TITLE = `${APP_NAME} ${APP_SUBTITLE}`;
export const DISPLAY_ASPECT = DISPLAY_W / DISPLAY_H;
/** Scale effects and radii against a 240 px short side. */
export const DISPLAY_SCALE = Math.min(DISPLAY_W, DISPLAY_H) / 240;

/** Fit the display preview into a square of the given size. */
export function fitDisplay(maxSide: number): { width: number; height: number } {
  const k = maxSide / Math.max(DISPLAY_W, DISPLAY_H);
  return { width: Math.round(DISPLAY_W * k), height: Math.round(DISPLAY_H * k) };
}
