// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { FIRA_MONO_FAMILY } from '../bannerFonts';
import { RenderContext } from '../../types';

export function drawDisplayCalibrationTest(rc: RenderContext) {
  const { ctx, width, height, progress } = rc;

  ctx.fillStyle = '#0a0a0f';
  ctx.fillRect(0, 0, width, height);

  // I bordi di 1 pixel seguono i bordi reali dello schermo (per verificare offset e ritaglio)
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  // Inner 1-pixel boundary (green)
  ctx.strokeStyle = '#22c55e';
  ctx.strokeRect(2.5, 2.5, width - 5, height - 5);

  // Il resto e disegnato su una tela di 240x240 centrata e scalata sul lato corto, cosi il
  // layout resta identico su qualsiasi risoluzione
  const unit = Math.min(width, height) / 240;
  ctx.save();
  ctx.translate((width - 240 * unit) / 2, (height - 240 * unit) / 2);
  ctx.scale(unit, unit);

  // Title / Hardware Specs in clean mono
  ctx.fillStyle = '#94a3b8';
  ctx.font = `10px ${FIRA_MONO_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.fillText(`${width}x${height} RGB TFT TEST`, 120, 24);

  // 1. RGB Primary & Secondary Color Blocks (Red, Green, Blue, Yellow, Cyan, Magenta, White, Black)
  const colors = [
    '#ff0000', '#00ff00', '#0000ff',
    '#ffff00', '#00ffff', '#ff00ff',
    '#ffffff', '#555555'
  ];
  const barWidth = 24;
  const startX = 24;
  colors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(startX + i * barWidth, 34, barWidth, 22);
    ctx.strokeStyle = '#1e293b';
    ctx.strokeRect(startX + i * barWidth, 34, barWidth, 22);
  });

  // 2. Grayscale Ramp (8 steps from pure black to pure white)
  const steps = 8;
  const grayWidth = 24;
  for (let i = 0; i < steps; i++) {
    const val = Math.floor((i / (steps - 1)) * 255);
    ctx.fillStyle = `rgb(${val},${val},${val})`;
    ctx.fillRect(startX + i * grayWidth, 62, grayWidth, 18);
  }

  // 3. Central Animated Synchronizer
  const cx = 120;
  const cy = 135;
  const radius = 38;

  // Outer circular calibration ring
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Crosshairs
  ctx.strokeStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(cx - radius - 10, cy);
  ctx.lineTo(cx + radius + 10, cy);
  ctx.moveTo(cx, cy - radius - 10);
  ctx.lineTo(cx, cy + radius + 10);
  ctx.stroke();

  // Rotating radar tick (to test motion judder and frame drops)
  const angle = progress * Math.PI * 2;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  ctx.stroke();

  // Center reference dots (warm tones)
  ctx.fillStyle = '#8b451f';
  ctx.beginPath();
  ctx.arc(cx - 8, cy - 2, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(cx + 8, cy - 2, 6, 0, Math.PI * 2);
  ctx.fill();

  // 4. Moving Smooth Gradients (bottom bar)
  const grad = ctx.createLinearGradient(16, 0, 224, 0);
  const hueShift = (progress * 360) % 360;
  grad.addColorStop(0, `hsl(${hueShift}, 90%, 50%)`);
  grad.addColorStop(0.5, `hsl(${(hueShift + 120) % 360}, 90%, 50%)`);
  grad.addColorStop(1, `hsl(${(hueShift + 240) % 360}, 90%, 50%)`);

  ctx.fillStyle = grad;
  ctx.fillRect(16, 188, 208, 14);

  // Checkerboard micro-pattern (1px pixel sharpness check)
  for (let x = 16; x < 224; x += 4) {
    for (let y = 208; y < 220; y += 4) {
      if (((x + y) / 4) % 2 === 0) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  // Frame indicator
  ctx.fillStyle = '#64748b';
  ctx.font = `9px ${FIRA_MONO_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.fillText(`FRAME ${rc.frameIndex + 1}/${rc.totalFrames} · ${(progress * 100).toFixed(0)}%`, 120, 232);
  ctx.restore();
}
