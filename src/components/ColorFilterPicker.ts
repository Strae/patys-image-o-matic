// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { html, type PropertyValues } from 'lit';
import { property, query } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { PimElement } from '../ui/pim-element';
import { ColorFilter } from '../types';
import { COLOR_FILTER_OPTIONS, applyPostEffects, applyPreEffects } from '../lib/imageEffects';
import { DISPLAY_H, DISPLAY_W } from '../lib/target';

class FilterThumbnail extends PimElement {
  @property({ attribute: false }) filter!: ColorFilter;
  @property({ attribute: false }) drawSource!: (ctx: CanvasRenderingContext2D) => void;
  @property({ attribute: false }) sourceKey!: string;
  @query('[data-role="canvasRef"]') private canvasRef!: HTMLCanvasElement | null;

  protected updated(changed: PropertyValues) {
    if (!changed.has('filter') && !changed.has('sourceKey')) return;
    const ctx = this.canvasRef?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, DISPLAY_W, DISPLAY_H);
    ctx.save();
    applyPreEffects(ctx, 'none', this.filter, 0);
    this.drawSource(ctx);
    ctx.restore();
    applyPostEffects(ctx, 'none', this.filter, 0);
  }

  protected render() {
    return html`<canvas
      data-role="canvasRef"
      width=${DISPLAY_W}
      height=${DISPLAY_H}
      class="w-full rounded"
      style=${styleMap({ aspectRatio: `${DISPLAY_W} / ${DISPLAY_H}` })}
    ></canvas>`;
  }
}

customElements.define('pim-filter-thumbnail', FilterThumbnail);

export class ColorFilterPicker extends PimElement {
  @property({ attribute: false }) value!: ColorFilter;
  @property({ attribute: false }) onChange!: (filter: ColorFilter) => void;
  @property({ attribute: false }) drawSource!: (ctx: CanvasRenderingContext2D) => void;
  @property({ attribute: false }) sourceKey!: string;

  protected render() {
    const { value, onChange, drawSource, sourceKey } = this;

    return html`<div class="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-9 gap-2">
      ${COLOR_FILTER_OPTIONS.map((option) => {
        const isSelected = value === option.id;
        return html`<button
          @click=${() => onChange(option.id)}
          title=${option.description}
          class=${`p-1 rounded-lg border flex flex-col gap-1 items-center transition-all cursor-pointer ${
            isSelected
              ? 'bg-amber-500/15 border-amber-500 ring-1 ring-amber-500/40'
              : 'bg-slate-950/70 border-slate-800 hover:bg-slate-800'
          }`}
        >
          <pim-filter-thumbnail
            .filter=${option.id}
            .drawSource=${drawSource}
            .sourceKey=${sourceKey}
          ></pim-filter-thumbnail>
          <span
            class=${`text-[10px] truncate w-full text-center ${isSelected ? 'text-amber-300' : 'text-slate-400'}`}
          >
            ${option.name}
          </span>
        </button>`;
      })}
    </div>`;
  }
}

customElements.define('pim-color-filter-picker', ColorFilterPicker);
