// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { html, type PropertyValues } from 'lit';
import { property, state, query } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { PimElement } from '../ui/pim-element';
import { icon } from '../ui/icon';
import { Download, Eye, Code, Check, Loader2 } from 'lucide';
import { TestAnimationMeta } from '../types';
import { generateGif, renderFrame } from '../lib/gifGenerator';
import { DISPLAY_H, DISPLAY_RES, DISPLAY_RES_FILE, DISPLAY_W, fitDisplay } from '../lib/target';

// Anteprima della scheda: stesse proporzioni del display, lato lungo 176 px
const PREVIEW = fitDisplay(176);

export class GifCard extends PimElement {
  @property({ attribute: false }) meta!: TestAnimationMeta;
  @property({ attribute: false }) isSelected!: boolean;
  @property({ attribute: false }) onSelect!: () => void;
  @property({ attribute: false }) onTest?: () => void;
  @property({ attribute: false }) onOpenCode!: (id: string, title: string) => void;
  @state() private isGenerating: boolean = false;
  @state() private downloadProgress: number = 0;
  @state() private downloaded: boolean = false;
  @query('[data-role="previewCanvasRef"]') private previewCanvasRef!: HTMLCanvasElement | null;

  private stopPreview?: () => void;

  connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }

  disconnectedCallback() {
    this.stopPreview?.();
    this.stopPreview = undefined;
    super.disconnectedCallback();
  }

  protected updated(changed: PropertyValues) {
    if (!this.isConnected || (this.stopPreview && !changed.has('meta'))) return;
    this.stopPreview?.();
    const meta = this.meta;
    let frame = 0;
    const totalFrames = Math.max(2, Math.round(meta.defaultFps * meta.durationSec));
    let lastTime = performance.now();
    let animId: number;

    const canvas = this.previewCanvasRef;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const interval = 1000 / meta.defaultFps;

    const loop = (now: number) => {
      if (now - lastTime >= interval) {
        lastTime = now;
        frame = (frame + 1) % totalFrames;
        const timeSec = frame / meta.defaultFps;
        renderFrame(
          meta.id,
          ctx,
          frame,
          totalFrames,
          timeSec,
          totalFrames / meta.defaultFps,
          meta.recommendedBg
        );
      }
      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    this.stopPreview = () => cancelAnimationFrame(animId);
  }

  protected render() {
    const { meta, isSelected, onSelect, onTest, onOpenCode, isGenerating, downloadProgress, downloaded } =
      this;

    const handleDownloadGif = async (e: MouseEvent) => {
      e.stopPropagation();
      this.isGenerating = true;
      this.downloadProgress = 0;

      try {
        const res = await generateGif(
          meta.id,
          {
            fps: meta.defaultFps,
            durationSec: meta.durationSec,
            colorCount: 128,
            bgColor: meta.recommendedBg,
          },
          (p) => (this.downloadProgress = Math.round(p * 100))
        );

        // Trigger download
        const a = document.createElement('a');
        a.href = res.dataUrl;
        const cleanName = `${meta.id}_${DISPLAY_RES_FILE}_${meta.durationSec}s_${meta.defaultFps}fps.gif`;
        a.download = cleanName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        this.downloaded = true;
        setTimeout(() => (this.downloaded = false), 2500);
      } catch (err) {
        console.error('Could not generate GIF:', err);
      } finally {
        this.isGenerating = false;
        this.downloadProgress = 0;
      }
    };

    return html`<div
      @click=${onSelect}
      class=${`group relative bg-[#11141c] rounded-xl border transition-all cursor-pointer overflow-hidden flex flex-col ${
        isSelected
          ? 'border-amber-500 ring-2 ring-amber-500/30 shadow-lg shadow-amber-500/10'
          : 'border-slate-800 hover:border-slate-700 hover:shadow-md'
      }`}
    >
      <div
        class="relative w-full bg-[#0a0a0f] flex items-center justify-center p-3 border-b border-slate-800/80"
        style=${styleMap({ minHeight: '200px' })}
      >
        <div
          class="relative rounded-lg overflow-hidden border border-slate-800 shadow-inner bg-black flex items-center justify-center"
          style=${styleMap({ width: `${PREVIEW.width}px`, height: `${PREVIEW.height}px` })}
        >
          <canvas
            data-role="previewCanvasRef"
            width=${DISPLAY_W}
            height=${DISPLAY_H}
            class="w-full h-full object-contain block"
            style=${styleMap({ imageRendering: 'pixelated' })}
          ></canvas>

          <span
            class="absolute bottom-1 right-1 text-[9px] font-mono text-slate-300 bg-black/75 px-1 py-0.5 rounded"
          >
            ${DISPLAY_RES}
          </span>
        </div>

        <div
          class="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2"
        >
          <button
            @click=${(e: MouseEvent) => {
              e.stopPropagation();
              (onTest ?? onSelect)();
            }}
            class="px-3 py-1.5 bg-slate-900/90 text-amber-400 text-xs font-semibold rounded-lg border border-slate-700 flex items-center gap-1.5 shadow-lg hover:bg-slate-800"
          >
            ${icon(Eye, 'w-3.5 h-3.5')} Open in simulator
          </button>
        </div>
      </div>

      <div class="p-4 flex-1 flex flex-col justify-between gap-3">
        <div>
          <div class="flex items-center justify-between gap-2 mb-1">
            <h3
              class="text-sm font-semibold text-slate-100 truncate group-hover:text-amber-400 transition-colors"
            >
              ${meta.title}
            </h3>
            <span class="text-[11px] font-mono text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded shrink-0">
              ${meta.durationSec}s · ${meta.defaultFps} FPS
            </span>
          </div>

          ${meta.isPhotoBased && html`<p class="text-[11px] text-slate-400 mb-1">${meta.subtitle}</p>`}
          <p class="text-xs text-slate-400 line-clamp-2 mb-2">${meta.description}</p>

          <div class="text-[11px] text-slate-400 bg-slate-900/60 p-2 rounded border border-slate-800/80">
            <span class="text-slate-300 font-medium">Test purpose:</span>${' '} ${meta.testPurpose}
          </div>
        </div>

        <div class="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
          <button
            @click=${(e: MouseEvent) => {
              e.stopPropagation();
              onOpenCode(meta.id, meta.title);
            }}
            class="px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-200 bg-slate-900 hover:bg-slate-800 rounded-md border border-slate-800 flex items-center gap-1 transition-colors"
            title="Arduino C++ code / RGB565"
          >
            ${icon(Code, 'w-3.5 h-3.5')}
            <span class="hidden sm:inline">ESP32 code</span>
          </button>

          <button
            @click=${handleDownloadGif}
            ?disabled=${isGenerating}
            class=${`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all shadow-sm ${
              downloaded
                ? 'bg-emerald-600 text-white'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50'
            }`}
          >
            ${
              isGenerating
                ? html`
                    ${icon(Loader2, 'w-3.5 h-3.5 animate-spin')}
                    <span>${downloadProgress}%</span>
                  `
                : downloaded
                  ? html` ${icon(Check, 'w-3.5 h-3.5')} Downloaded `
                  : html` ${icon(Download, 'w-3.5 h-3.5')} Download .GIF `
            }
          </button>
        </div>
      </div>
    </div>`;
  }
}

customElements.define('pim-gif-card', GifCard);
