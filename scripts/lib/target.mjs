// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import fs from 'node:fs';
import path from 'node:path';

export const TARGET_FORMAT = 'a profile ID (c6, 32e or watch) or "WIDTHxHEIGHT|Description"';
const MIN_SIDE = 32;
const MAX_SIDE = 2048;

function dimensions(width, height, description) {
  if (
    ![width, height].every((side) => Number.isInteger(side) && side >= MIN_SIDE && side <= MAX_SIDE)
    || typeof description !== 'string'
  ) {
    throw new Error(`Invalid display configuration. Each side must be an integer from ${MIN_SIDE} to ${MAX_SIDE} pixels.`);
  }
  return { width, height, description: description.trim() || `${width}×${height}` };
}

/** Resolve a named profile or a custom resolution. An explicit CLI choice wins over the environment. */
export function resolveTarget(root, selection = process.env.DISPLAY_TARGET) {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'config', 'displays.json'), 'utf8'));
  const selected = (selection || config.defaultTarget).trim();
  if (Object.hasOwn(config.targets, selected)) {
    const { width, height, description } = config.targets[selected];
    return dimensions(width, height, description);
  }

  const match = /^(\d{1,5})\s*[x×]\s*(\d{1,5})\s*(?:\|(.*))?$/i.exec(selected);
  if (!match) throw new Error(`Invalid display target ${JSON.stringify(selected)}. Use ${TARGET_FORMAT}.`);
  return dimensions(Number(match[1]), Number(match[2]), match[3] ?? '');
}
