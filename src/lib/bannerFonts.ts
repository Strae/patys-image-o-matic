// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

export const CANTARELL_FAMILY = 'Cantarell, sans-serif';
export const FIRA_MONO_FAMILY = '"Fira Mono", monospace';

export interface BannerFontOption {
  family: string;
  label: string;
  hasBold: boolean;
}

export const BANNER_FONTS: BannerFontOption[] = [
  { family: CANTARELL_FAMILY, label: 'Cantarell', hasBold: true },
  { family: FIRA_MONO_FAMILY, label: 'Fira Mono', hasBold: true },
];

/** Load the requested face before measuring or drawing text on a canvas. */
export async function ensureFontLoaded(font: string): Promise<void> {
  try {
    await document.fonts.load(font);
  } catch {
    // The canvas uses the family's fallback if the font cannot be loaded.
  }
}
