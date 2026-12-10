// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { DISPLAY_H, DISPLAY_W } from './target';

export const GENERATED_COLLECTION = 'generated-samples';

const palettes = [
  ['Deep Space', 235, 320],
  ['Sunset', 285, 24],
  ['High Contrast', 160, 54],
  ['Lagoon', 198, 155],
  ['Heat Map', 11, 48],
  ['Electric Blue', 255, 195],
] as const;

/** Render abstract examples at the native display resolution without a network request. */
export function generateSampleImages(): Record<string, string> {
  const canvas = document.createElement('canvas');
  canvas.width = DISPLAY_W;
  canvas.height = DISPLAY_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is required to generate the sample gallery.');

  const size = Math.min(canvas.width, canvas.height);
  return Object.fromEntries(palettes.map(([, base, accent], index) => {
    const background = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    background.addColorStop(0, `hsl(${base} 80% 10%)`);
    background.addColorStop(1, `hsl(${base} 65% 35%)`);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < 30; i++) {
      const hue = i % 3 === 0 ? base : accent;
      const radius = size * (0.008 + Math.random() ** 2 * 0.3);
      ctx.beginPath();
      ctx.arc(Math.random() * canvas.width, Math.random() * canvas.height, radius, 0, 2 * Math.PI);
      ctx.fillStyle = `hsl(${hue} 85% ${36 + Math.random() * 49}% / ${0.25 + Math.random() * 0.65})`;
      ctx.fill();
    }

    return [`featured_${index + 1}.png`, canvas.toDataURL('image/png')];
  }));
}

export const GENERATED_SAMPLE_TITLES = palettes.map(([name]) => name);
