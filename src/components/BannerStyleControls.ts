// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import 'nui.sh.litcomponents/native-select';
import 'nui.sh.litcomponents/slider';
import { html, type PropertyValues } from 'lit';
import { property, state } from 'lit/decorators.js';
import { PimElement } from '../ui/pim-element';
import { icon } from '../ui/icon';
import { Upload } from 'lucide';
import { BannerStyle } from '../types';
import { bannerFont } from '../lib/animations/bannerRenderer';
import { BANNER_FONTS, BannerFontOption, ensureFontLoaded } from '../lib/bannerFonts';

// I font caricati restano registrati in document.fonts per tutta la sessione
const uploadedFonts: BannerFontOption[] = [];

class ColorField extends PimElement {
  @property({ attribute: false }) label!: string;
  @property({ attribute: false }) value!: string;
  @property({ attribute: false }) onChange!: (value: string) => void;
  @state() private draft = '';

  protected willUpdate(changed: PropertyValues) {
    if (changed.has('value')) this.draft = this.value;
  }

  protected render() {
    const { label, value, onChange, draft } = this;

    return html`<label class="flex flex-col gap-1">
      <span class="text-[11px] text-slate-400">${label}</span>
      <div class="flex items-center gap-1.5">
        <input
          type="color"
          .value=${value}
          @input=${(e: Event) => onChange((e.currentTarget as HTMLInputElement).value)}
          class="w-8 h-7 rounded border border-slate-700 bg-slate-950 cursor-pointer shrink-0"
        />
        <input
          type="text"
          .value=${draft}
          maxlength=${7}
          @input=${(e: Event) => {
            const next = (e.currentTarget as HTMLInputElement).value.trim();
            this.draft = next;
            if (/^#[0-9a-fA-F]{6}$/.test(next)) onChange(next.toLowerCase());
          }}
          class="w-full min-w-0 bg-slate-950 border border-slate-700 text-slate-200 rounded px-2 py-1 text-xs font-mono focus:outline-none focus:border-amber-500"
        />
      </div>
    </label>`;
  }
}

customElements.define('pim-color-field', ColorField);

export class BannerStyleControls extends PimElement {
  @property({ attribute: false }) bannerStyle!: BannerStyle;
  @property({ attribute: false }) onChange!: (style: BannerStyle) => void;
  @state() private fontError: string | null = null;

  protected render() {
    const { bannerStyle: style, onChange, fontError } = this;

    const update = (patch: Partial<BannerStyle>) => {
      const next = { ...style, ...patch };
      onChange(next);
      // Il canvas non scarica da solo i webfont: a caricamento finito si ridisegna
      if (patch.fontFamily || patch.fontWeight) {
        void ensureFontLoaded(bannerFont(next)).then(() => {
          const current = this.bannerStyle;
          if (current.fontFamily === next.fontFamily && current.fontWeight === next.fontWeight) {
            onChange({ ...current });
          }
        });
      }
    };

    const fonts = [...BANNER_FONTS, ...uploadedFonts];
    const currentFont = fonts.find((font) => font.family === style.fontFamily);
    const canBold = currentFont?.hasBold ?? false;
    const selectFont = (family: string) => {
      const font = fonts.find((f) => f.family === family);
      // Bold solo se il font lo prevede davvero (niente grassetto finto)
      update({ fontFamily: family, fontWeight: font?.hasBold ? 700 : 400 });
    };

    const fontGroups = [
      { group: 'Included fonts', items: BANNER_FONTS.map(({ family, label }) => ({ value: family, label })) },
    ];
    if (uploadedFonts.length) {
      fontGroups.push({
        group: 'Custom fonts',
        items: uploadedFonts.map(({ family, label }) => ({ value: family, label })),
      });
    }

    const handleFontUpload = async (file: File) => {
      this.fontError = null;
      try {
        const label = file.name.replace(/\.(ttf|otf|woff2?)$/i, '');
        const family = `BannerFont-${label.replace(/[^a-zA-Z0-9]/g, '')}-${uploadedFonts.length}`;
        const face = new FontFace(family, await file.arrayBuffer());
        await face.load();
        document.fonts.add(face);
        const option = { family: `"${family}"`, label, hasBold: false };
        uploadedFonts.push(option);
        this.requestUpdate();
        update({ fontFamily: option.family, fontWeight: 400 });
      } catch {
        this.fontError = 'Invalid font. Choose a .ttf, .otf, .woff, or .woff2 file.';
      }
    };

    const toggleClass = (active: boolean) =>
      `flex-1 px-2 py-1 text-xs rounded border transition-colors ${
        active
          ? 'bg-amber-500 text-slate-950 font-bold border-amber-500'
          : 'bg-slate-800 text-slate-400 border-slate-700'
      }`;

    return html`<div class="flex flex-col gap-3 pt-1">
      <div class="grid grid-cols-2 gap-3">
        <div class="flex flex-col gap-1">
          <span class="text-[11px] text-slate-400">Position</span>
          <div class="flex gap-1">
            <button
              class=${toggleClass(style.position === 'top')}
              @click=${() => update({ position: 'top' })}
            >
              Top
            </button>
            <button
              class=${toggleClass(style.position === 'bottom')}
              @click=${() => update({ position: 'bottom' })}
            >
              Bottom
            </button>
          </div>
        </div>
        <div class="flex flex-col gap-1">
          <span class="text-[11px] text-slate-400">Scroll direction</span>
          <div class="flex gap-1">
            <button
              class=${toggleClass(style.direction === 'rtl')}
              @click=${() => update({ direction: 'rtl' })}
            >
              ← Left
            </button>
            <button
              class=${toggleClass(style.direction === 'ltr')}
              @click=${() => update({ direction: 'ltr' })}
            >
              Right →
            </button>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <pim-color-field
          .label=${'Background'}
          .value=${style.backgroundColor}
          .onChange=${(v: string) => update({ backgroundColor: v })}
        ></pim-color-field>
        <pim-color-field
          .label=${'Text'}
          .value=${style.textColor}
          .onChange=${(v: string) => update({ textColor: v })}
        ></pim-color-field>
        <pim-color-field
          .label=${'Border'}
          .value=${style.borderColor}
          .onChange=${(v: string) => update({ borderColor: v })}
        ></pim-color-field>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label class="flex flex-col gap-1">
          <span class="flex justify-between text-[11px] text-slate-400">
            Border width <span class="font-mono text-amber-400">${style.borderWidth}px</span>
          </span>
          <nlc-slider
            aria-label="Banner border width"
            size="sm"
            min=${0}
            max=${6}
            step=${0.5}
            .value=${style.borderWidth}
            @input=${(e: Event) => update({ borderWidth: Number((e.currentTarget as HTMLElementTagNameMap['nlc-slider']).value) })}
            class="w-full"
          ></nlc-slider>
        </label>
        <label class="flex flex-col gap-1">
          <span class="flex justify-between text-[11px] text-slate-400">
            Font size <span class="font-mono text-amber-400">${style.fontSize}px</span>
          </span>
          <nlc-slider
            aria-label="Banner font size"
            size="sm"
            min=${8}
            max=${28}
            step=${1}
            .value=${style.fontSize}
            @input=${(e: Event) => update({ fontSize: Number((e.currentTarget as HTMLElementTagNameMap['nlc-slider']).value) })}
            class="w-full"
          ></nlc-slider>
        </label>
      </div>

      <div class="flex flex-col gap-1">
        <span class="text-[11px] text-slate-400">Font</span>
        <div class="flex gap-2">
          <nlc-native-select
            aria-label="Banner font"
            size="xs"
            class="flex-1 min-w-0"
            .value=${style.fontFamily}
            .data=${fontGroups}
            @change=${(e: Event) => {
              const value = (e.currentTarget as HTMLElementTagNameMap['nlc-native-select']).value;
              if (value) selectFont(value);
            }}
          ></nlc-native-select>
          <button
            class=${`px-2.5 py-1 text-xs rounded border transition-colors shrink-0 font-bold ${
              !canBold
                ? 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                : style.fontWeight === 700
                  ? 'bg-amber-500 text-slate-950 border-amber-500'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
            ?disabled=${!canBold}
            title=${canBold ? 'Bold' : 'This font has one weight'}
            @click=${() => update({ fontWeight: style.fontWeight === 700 ? 400 : 700 })}
          >
            B
          </button>
          <label
            class="px-2.5 py-1 text-xs rounded border border-slate-700 bg-slate-800 text-amber-400 hover:bg-slate-700 flex items-center gap-1 cursor-pointer shrink-0"
          >
            ${icon(Upload, 'w-3.5 h-3.5')} Upload font
            <input
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              class="hidden"
              @change=${(e: Event) => {
                const file = (e.currentTarget as HTMLInputElement).files?.[0];
                if (file) handleFontUpload(file);
                (e.currentTarget as HTMLInputElement).value = '';
              }}
            />
          </label>
        </div>
        <span class=${`text-[10px] ${fontError ? 'text-red-400' : 'text-slate-500'}`}>
          ${fontError ?? 'Bundled fonts and fonts you upload are loaded locally.'}
        </span>
      </div>
    </div>`;
  }
}

customElements.define('pim-banner-style-controls', BannerStyleControls);
