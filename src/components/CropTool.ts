// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import 'nui.sh.litcomponents/button';
import 'nui.sh.litcomponents/slider';
import { html, type PropertyValues } from 'lit';
import { property, state, query } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { PimElement } from '../ui/pim-element';
import { icon } from '../ui/icon';
import { Crop, Download, FolderInput, RotateCcw, X } from 'lucide';
import {
  CropFormat,
  CropRegion,
  blobToImage,
  canvasToBlob,
  renderCrop,
  safeFileStem,
  saveToResources,
} from '../lib/cropImage';
import { DISPLAY_H, DISPLAY_RES, DISPLAY_RES_FILE, DISPLAY_W, fitDisplay } from '../lib/target';

// Riquadro di ritaglio a schermo: stesse proporzioni del display, lato lungo 340 px
const VIEWPORT = fitDisplay(340);
const MAX_ZOOM = 5;

export class CropTool extends PimElement {
  @property({ attribute: false }) image!: HTMLImageElement;
  @property({ attribute: false }) name!: string;
  @property({ attribute: false }) onCancel!: () => void;
  @property({ attribute: false }) onUse!: (image: HTMLImageElement, name: string) => void;
  @state() private zoom = 1;
  @state() private offset = { x: 0, y: 0 };
  @state() private format: CropFormat = 'jpeg';
  @state() private folder = 'personali';
  @state() private status: { kind: 'ok' | 'error'; text: string } | null = null;
  @state() private outputBytes: number | null = null;
  @query('[data-role="viewportRef"]') private viewportRef!: HTMLCanvasElement | null;
  @query('[data-role="previewRef"]') private previewRef!: HTMLCanvasElement | null;
  private dragRef: { x: number; y: number; offsetX: number; offsetY: number } | null = null;

  private get imageWidth() {
    return this.image.naturalWidth || this.image.width;
  }
  private get imageHeight() {
    return this.image.naturalHeight || this.image.height;
  }
  private get baseScale() {
    return Math.max(VIEWPORT.width / this.imageWidth, VIEWPORT.height / this.imageHeight);
  }

  private getRegion(): CropRegion {
    const scale = this.baseScale * this.zoom;
    const left = VIEWPORT.width / 2 + this.offset.x - (this.imageWidth * scale) / 2;
    const top = VIEWPORT.height / 2 + this.offset.y - (this.imageHeight * scale) / 2;
    return {
      x: -left / scale,
      y: -top / scale,
      width: VIEWPORT.width / scale,
      height: VIEWPORT.height / scale,
    };
  }

  protected updated(changed: PropertyValues) {
    if (!changed.has('image') && !changed.has('zoom') && !changed.has('offset')) return;
    const viewport = this.viewportRef?.getContext('2d');
    const preview = this.previewRef?.getContext('2d');
    if (!viewport || !preview) return;
    const r = this.getRegion();
    viewport.imageSmoothingQuality = 'high';
    viewport.clearRect(0, 0, VIEWPORT.width, VIEWPORT.height);
    viewport.drawImage(this.image, r.x, r.y, r.width, r.height, 0, 0, VIEWPORT.width, VIEWPORT.height);
    // Griglia dei terzi per comporre l'inquadratura
    viewport.strokeStyle = 'rgba(255,255,255,0.35)';
    viewport.lineWidth = 1;
    for (const f of [1 / 3, 2 / 3]) {
      viewport.beginPath();
      viewport.moveTo(VIEWPORT.width * f, 0);
      viewport.lineTo(VIEWPORT.width * f, VIEWPORT.height);
      viewport.moveTo(0, VIEWPORT.height * f);
      viewport.lineTo(VIEWPORT.width, VIEWPORT.height * f);
      viewport.stroke();
    }
    const output = renderCrop(this.image, r);
    preview.clearRect(0, 0, DISPLAY_W, DISPLAY_H);
    preview.drawImage(output, 0, 0);
    this.outputBytes = null;
  }

  protected render() {
    const { image, name, onCancel, onUse, zoom, offset, format, folder, status, outputBytes } = this;

    const width = this.imageWidth;
    const height = this.imageHeight;
    const baseScale = this.baseScale;
    const scale = baseScale * zoom;

    // L'immagine deve sempre coprire tutto il riquadro
    const clampOffset = (x: number, y: number, currentScale = scale) => {
      const maxX = Math.max(0, (width * currentScale - VIEWPORT.width) / 2);
      const maxY = Math.max(0, (height * currentScale - VIEWPORT.height) / 2);
      return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
    };

    const setZoomKeepingCenter = (next: number) => {
      const clamped = Math.min(MAX_ZOOM, Math.max(1, next));
      const ratio = clamped / zoom;
      const nextScale = baseScale * clamped;
      this.zoom = clamped;
      this.offset = clampOffset(this.offset.x * ratio, this.offset.y * ratio, nextScale);
    };

    const onPointerDown = (e: PointerEvent) => {
      (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
      this.dragRef = { x: e.clientX, y: e.clientY, offsetX: offset.x, offsetY: offset.y };
    };
    const onPointerMove = (e: PointerEvent) => {
      const drag = this.dragRef;
      if (!drag) return;
      this.offset = clampOffset(drag.offsetX + e.clientX - drag.x, drag.offsetY + e.clientY - drag.y);
    };
    const onPointerUp = () => {
      this.dragRef = null;
    };

    const stem = `${safeFileStem(name)}_${DISPLAY_RES_FILE}`;
    const extension = format === 'jpeg' ? 'jpg' : 'png';

    const produceBlob = async () => {
      const blob = await canvasToBlob(renderCrop(image, this.getRegion()), format);
      this.outputBytes = blob.size;
      return blob;
    };

    const handleUse = async () => {
      onUse(await blobToImage(await produceBlob()), stem);
    };

    const handleDownload = async () => {
      const blob = await produceBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${stem}.${extension}`;
      a.click();
      URL.revokeObjectURL(url);
    };

    const handleSave = async () => {
      this.status = null;
      try {
        const savedPath = await saveToResources(await produceBlob(), folder, `${stem}.${extension}`);
        this.status = { kind: 'ok', text: `Saved to ${savedPath}. Reload to see it in the gallery.` };
      } catch (error) {
        this.status = { kind: 'error', text: error instanceof Error ? error.message : 'Could not save' };
      }
    };

    return html`<div
      class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      @click=${onCancel}
    >
      <div
        class="bg-[#11141c] border border-slate-700 rounded-xl shadow-2xl p-5 w-full max-w-3xl max-h-[95vh] overflow-y-auto flex flex-col gap-4"
        @click=${(e: MouseEvent) => e.stopPropagation()}
      >
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold text-slate-100 flex items-center gap-2">
            ${icon(Crop, 'w-4 h-4 text-amber-400')} Crop to display (${DISPLAY_RES})
          </h3>
          <button @click=${onCancel} class="text-slate-400 hover:text-slate-200" title="Close">
            ${icon(X, 'w-4 h-4')}
          </button>
        </div>

        <div class="flex flex-wrap gap-5 justify-center">
          <div class="flex flex-col gap-2 items-center">
            <canvas
              data-role="viewportRef"
              width=${VIEWPORT.width}
              height=${VIEWPORT.height}
              class="rounded-md border border-slate-700 cursor-grab active:cursor-grabbing touch-none"
              @pointerdown=${onPointerDown}
              @pointermove=${onPointerMove}
              @pointerup=${onPointerUp}
              @pointercancel=${onPointerUp}
              @wheel=${(e: WheelEvent) => setZoomKeepingCenter(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))}
            ></canvas>
            <span class="text-[11px] text-slate-500">Drag to move. Scroll or use the slider to zoom.</span>
            <div class="flex items-center gap-2 w-full">
              <span class="text-[11px] text-slate-400">Zoom</span>
              <nlc-slider
                aria-label="Crop zoom"
                size="sm"
                min=${1}
                max=${MAX_ZOOM}
                step=${0.01}
                .value=${zoom}
                @input=${(e: Event) => setZoomKeepingCenter(Number((e.currentTarget as HTMLElementTagNameMap['nlc-slider']).value))}
                class="flex-1"
              ></nlc-slider>
              <button
                @click=${() => {
                  this.zoom = 1;
                  this.offset = { x: 0, y: 0 };
                }}
                class="text-slate-400 hover:text-slate-200"
                title="Reset position and zoom"
              >
                ${icon(RotateCcw, 'w-3.5 h-3.5')}
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-2 items-center">
            <canvas
              data-role="previewRef"
              width=${DISPLAY_W}
              height=${DISPLAY_H}
              class="rounded-md border border-slate-700 bg-black"
              style=${styleMap({ width: `${fitDisplay(240).width}px`, height: `${fitDisplay(240).height}px` })}
            ></canvas>
            <span class="text-[11px] text-slate-500 text-center max-w-[240px]">
              Output matches the display resolution (${DISPLAY_RES}). The firmware loads JPEGs into RAM before
              decoding.
            </span>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-3">
          <div class="flex items-center gap-1 text-xs">
            <span class="text-slate-400">Format</span>
            ${(['jpeg', 'png'] as const).map(
              (f) =>
                html`<button
                  @click=${() => (this.format = f)}
                  class=${`px-2 py-0.5 rounded border ${
                    format === f
                      ? 'bg-amber-500 text-slate-950 font-bold border-amber-500'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  ${f === 'jpeg' ? 'JPEG (recommended)' : 'PNG'}
                </button>`
            )}
          </div>
          ${
            outputBytes !== null &&
            html`<span class="text-[11px] text-slate-400 font-mono"
              >${(outputBytes / 1024).toFixed(1)} KB</span
            >`
          }
          <div class="flex-1"></div>
          <nlc-button size="xs" variant="default" @click=${handleDownload}>
            ${icon(Download, 'w-3.5 h-3.5')} Download .${extension}
          </nlc-button>
          <nlc-button size="xs" @click=${handleUse}> ${icon(Crop, 'w-3.5 h-3.5')} Use in Studio </nlc-button>
        </div>

        ${
          import.meta.env.DEV &&
          html`<div
            class="flex flex-wrap items-center gap-2 text-xs bg-slate-900/60 border border-slate-800 rounded-lg p-2.5"
          >
            ${icon(FolderInput, 'w-4 h-4 text-amber-400')}
            <span class="text-slate-400">Save to</span>
            <code class="text-slate-300">resources/</code>
            <input
              .value=${folder}
              @input=${(e: Event) => (this.folder = (e.currentTarget as HTMLInputElement).value)}
              class="w-40 bg-slate-950 border border-slate-700 text-slate-200 rounded px-2 py-1 text-xs font-mono focus:outline-none focus:border-amber-500"
            />
            <nlc-button size="xs" variant="default" @click=${handleSave}> Save </nlc-button>
            <span class="text-[11px] text-slate-500 w-full"> Git ignores the resources/ directory. </span>
            ${
              status &&
              html`<span
                class=${`text-[11px] w-full ${status.kind === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}
              >
                ${status.text}
              </span>`
            }
          </div>`
        }
      </div>
    </div>`;
  }
}

customElements.define('pim-crop-tool', CropTool);
