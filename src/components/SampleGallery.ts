// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { html } from 'lit';
import { property, state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { PimElement } from '../ui/pim-element';
import { icon } from '../ui/icon';
import { FolderOpen, Images } from 'lucide';
import { SAMPLE_COLLECTIONS, SampleImage, sampleCredit } from '../lib/sampleImages';
import { GENERATED_COLLECTION } from '../lib/generatedSamples';
import { DISPLAY_H, DISPLAY_W } from '../lib/target';

const tabClass = (active: boolean) =>
  `px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer ${
    active ? 'bg-slate-800 text-amber-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
  }`;

export class SampleGallery extends PimElement {
  @property({ attribute: false }) selectedId!: string | null;
  @property({ attribute: false }) onSelect!: (image: SampleImage) => void;
  @state() private collectionId: string = SAMPLE_COLLECTIONS[0]?.id ?? '';
  @state() private categoryByCollection: Record<string, string> = {};

  protected render() {
    const { selectedId, onSelect, collectionId, categoryByCollection } = this;

    const collection = SAMPLE_COLLECTIONS.find((c) => c.id === collectionId) ?? SAMPLE_COLLECTIONS[0];
    const category = categoryByCollection[collection.id] ?? collection.categories[0]?.id;
    const images = collection.images.filter((image) => image.category === category);

    return html`<div class="flex flex-col gap-2.5">
      <div class="bg-slate-900/70 p-3.5 rounded-lg border border-slate-800 flex flex-col gap-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <label class="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            ${icon(Images, 'w-4 h-4 text-amber-400')} Image gallery
          </label>
          ${
            SAMPLE_COLLECTIONS.length > 1 &&
            html`<div class="flex flex-wrap gap-1">
              ${SAMPLE_COLLECTIONS.map(
                (c) =>
                  html`<button
                    @click=${() => (this.collectionId = c.id)}
                    class=${tabClass(c.id === collection.id)}
                  >
                    ${icon(FolderOpen, 'w-3 h-3 inline mr-1 -mt-0.5')} ${c.label} (${c.images.length})
                  </button>`
              )}
            </div>`
          }
        </div>

        ${
          collection.id !== GENERATED_COLLECTION &&
          html`<p
            class="text-[11px] text-slate-400 bg-slate-950/60 border border-slate-800 rounded px-2 py-1.5"
          >
            Local collection <code class="text-amber-300">resources/${collection.id}</code>
          </p>`
        }
        ${
          collection.categories.length > 1 &&
          html`<div class="flex flex-wrap gap-1">
            ${collection.categories.map(
              (c) =>
                html`<button
                  @click=${() => (this.categoryByCollection = { ...this.categoryByCollection, [collection.id]: c.id })}
                  class=${tabClass(c.id === category)}
                >
                  ${c.label}
                </button>`
            )}
          </div>`
        }

        <div class="grid grid-cols-5 sm:grid-cols-8 gap-1.5">
          ${images.map((image) => {
            const credit = sampleCredit(image);
            const description = credit ? `${image.label} · ${credit}` : image.label;
            return html`<button
              @click=${() => onSelect(image)}
              title=${description}
              class=${`rounded-md overflow-hidden border transition-all cursor-pointer ${
                selectedId === image.id
                  ? 'border-amber-500 ring-2 ring-amber-500/50'
                  : 'border-slate-800 hover:border-slate-500'
              }`}
            >
              <img
                src=${image.url}
                alt=${description}
                class="w-full object-cover"
                style=${styleMap({ aspectRatio: `${DISPLAY_W} / ${DISPLAY_H}` })}
                loading="lazy"
              />
            </button>`;
          })}
        </div>
      </div>
    </div>`;
  }
}

customElements.define('pim-sample-gallery', SampleGallery);
