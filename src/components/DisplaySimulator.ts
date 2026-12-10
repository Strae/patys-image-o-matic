// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import 'nui.sh.litcomponents/native-select';
import 'nui.sh.litcomponents/slider';
import { html, type PropertyValues } from 'lit';
import { property, state, query } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { PimElement } from '../ui/pim-element';
import { icon } from '../ui/icon';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  SkipBack,
  Sliders,
  Maximize2,
  Minimize2,
  Grid,
  Sun,
  Eye,
  Cpu,
} from 'lucide';
import { ColorMode, DisplayId } from '../types';
import { DEFAULT_DISPLAY_ID, DISPLAYS, displayBorderRadius, getDisplay } from '../lib/displays';
import { ANIMATION_REGISTRY, renderFrame } from '../lib/gifGenerator';
import { DISPLAY_DESCRIPTION, DISPLAY_H, DISPLAY_RES, DISPLAY_W } from '../lib/target';

// Livelli di zoom del simulatore: solo quelli che tengono il display entro 640 px sul lato lungo
const MAX_SIMULATOR_SIDE = 640;
const ZOOM_LEVELS = [0.5, 1, 1.5, 2].filter((z) => z * Math.max(DISPLAY_W, DISPLAY_H) <= MAX_SIMULATOR_SIDE);
const ANIMATION_OPTIONS = Object.values(ANIMATION_REGISTRY).map(({ meta }) => ({
  value: meta.id,
  label: meta.title,
}));
const COLOR_MODE_OPTIONS: { value: ColorMode; label: string }[] = [
  { value: 'rgb', label: 'Standard RGB' },
  { value: 'rgb565', label: 'RGB565 (16-bit quantized)' },
  { value: 'bgr', label: 'Swap red and blue' },
  { value: 'inverted', label: 'Inverted colors' },
  { value: 'grayscale', label: 'Grayscale' },
];
const MIN_SIDE = Math.min(DISPLAY_W, DISPLAY_H);

export class DisplaySimulator extends PimElement {
  @property({ attribute: false }) selectedAnimationId!: string;
  @property({ attribute: false }) onSelectAnimation?: (id: string) => void;
  @state() private isPlaying: boolean = true;
  @state() private currentFrame: number = 0;
  @state() private speed: number = 1;
  @state() private fps: number = 15;
  @state() private displayShape: DisplayId = DEFAULT_DISPLAY_ID;
  @state() private colorMode: ColorMode = 'rgb';
  @state() private zoomScale: number = [...ZOOM_LEVELS].reverse().find((z) => z <= 1.5) ?? 0.5;
  @state() private brightness: number = 100;
  @state() private contrast: number = 100;
  @state() private showPixelGrid: boolean = false;
  @state() private bgColor: string = '#111827';
  @state() private showControls: boolean = false;
  @query('[data-role="canvasRef"]') private canvasRef!: HTMLCanvasElement | null;
  private animRef: number | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }

  disconnectedCallback() {
    if (this.animRef !== null) cancelAnimationFrame(this.animRef);
    this.animRef = null;
    super.disconnectedCallback();
  }

  private get currentItem() {
    return ANIMATION_REGISTRY[this.selectedAnimationId] ?? ANIMATION_REGISTRY['calibration-pattern'];
  }

  private get totalFrames() {
    return Math.max(2, Math.round(this.fps * this.currentItem.meta.durationSec));
  }

  protected willUpdate(changed: PropertyValues) {
    if (!changed.has('selectedAnimationId')) return;
    this.fps = this.currentItem.meta.defaultFps;
    this.bgColor = this.currentItem.meta.recommendedBg;
    this.currentFrame = 0;
  }

  protected updated(changed: PropertyValues) {
    if (!this.isConnected) return;
    if (
      this.animRef === null ||
      ['isPlaying', 'speed', 'fps', 'selectedAnimationId'].some((key) => changed.has(key))
    ) {
      this.restartPlayback();
    }
    if (
      ['selectedAnimationId', 'currentFrame', 'fps', 'bgColor', 'displayShape', 'colorMode'].some((key) =>
        changed.has(key)
      )
    ) {
      this.drawFrame();
    }
  }

  private restartPlayback() {
    if (this.animRef !== null) cancelAnimationFrame(this.animRef);
    this.animRef = null;
    if (!this.isPlaying) return;
    const { fps, speed, totalFrames, isPlaying } = this;
    let lastTime = performance.now();
    const frameInterval = 1000 / (fps * speed);

    const tick = (now: number) => {
      const delta = now - lastTime;
      if (isPlaying && delta >= frameInterval) {
        lastTime = now - (delta % frameInterval);
        this.currentFrame = (this.currentFrame + 1) % totalFrames;
      }
      this.animRef = requestAnimationFrame(tick);
    };

    this.animRef = requestAnimationFrame(tick);
  }

  private drawFrame() {
    const { selectedAnimationId, currentFrame, totalFrames, fps, bgColor, displayShape, colorMode } = this;
    const canvas = this.canvasRef;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const timeSec = currentFrame / fps;
    renderFrame(
      selectedAnimationId,
      ctx,
      currentFrame,
      totalFrames,
      timeSec,
      totalFrames / fps,
      bgColor,
      displayShape
    );

    // Apply hardware color filter effects if enabled
    if (colorMode !== 'rgb') {
      const imgData = ctx.getImageData(0, 0, DISPLAY_W, DISPLAY_H);
      const d = imgData.data;

      for (let i = 0; i < d.length; i += 4) {
        let r = d[i];
        let g = d[i + 1];
        let b = d[i + 2];

        if (colorMode === 'inverted') {
          // Emulate un-inverted ST7789 bug
          r = 255 - r;
          g = 255 - g;
          b = 255 - b;
        } else if (colorMode === 'bgr') {
          // Swap Red and Blue
          const temp = r;
          r = b;
          b = temp;
        } else if (colorMode === 'rgb565') {
          // Emulate 16-bit RGB565 color quantization (5-6-5 bits)
          r = Math.round((r >> 3) * (255 / 31));
          g = Math.round((g >> 2) * (255 / 63));
          b = Math.round((b >> 3) * (255 / 31));
        } else if (colorMode === 'grayscale') {
          const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
          r = luma;
          g = luma;
          b = luma;
        }

        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
      }
      ctx.putImageData(imgData, 0, 0);
    }
  }

  protected render() {
    const {
      selectedAnimationId,
      onSelectAnimation,
      isPlaying,
      currentFrame,
      speed,
      fps,
      displayShape,
      colorMode,
      zoomScale,
      brightness,
      contrast,
      showPixelGrid,
      bgColor,
      showControls,
    } = this;

    const screenDisplay = getDisplay(displayShape);

    const currentItem = ANIMATION_REGISTRY[selectedAnimationId] || ANIMATION_REGISTRY['calibration-pattern'];
    const totalFrames = Math.max(2, Math.round(fps * currentItem.meta.durationSec));

    return html`<div
      class="bg-[#11141c] border border-slate-800 rounded-xl p-5 shadow-xl flex flex-col gap-4"
    >
      <div class="flex items-center justify-between border-b border-slate-800 pb-3">
        <div class="flex items-center gap-2">
          ${icon(Cpu, 'w-5 h-5 text-amber-500')}
          <h2 class="text-base font-semibold text-slate-100 whitespace-nowrap">Display Simulator</h2>
          <span class="text-xs text-slate-400 font-mono"> ${DISPLAY_RES} px · ${DISPLAY_DESCRIPTION} </span>
        </div>

        ${
          onSelectAnimation &&
          html`<nlc-native-select
            aria-label="Animation"
            class="w-44"
            size="sm"
            .value=${selectedAnimationId}
            .data=${ANIMATION_OPTIONS}
            @change=${(e: Event) => onSelectAnimation((e.currentTarget as HTMLElementTagNameMap['nlc-native-select']).value ?? '')}
          ></nlc-native-select>`
        }

        <div class="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg p-0.5">
          ${DISPLAYS.map(
            (display) =>
              html`<button
                @click=${() => (this.displayShape = display.id)}
                class=${`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  displayShape === display.id
                    ? 'bg-slate-800 text-amber-400 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title=${[display.controller, display.description].filter(Boolean).join(' · ')}
              >
                ${display.controller ? `${display.controller} ${display.label}` : display.label}
              </button>`
          )}
        </div>
      </div>

      <div
        class="relative flex flex-col items-center justify-center py-6 px-4 bg-[#090b10] rounded-lg border border-slate-800/80 overflow-hidden"
      >
        <div
          class="absolute inset-0 opacity-10 pointer-events-none bg-[radial-gradient(#38bdf8_1px,transparent_1px)] [background-size:16px_16px]"
        ></div>

        <div
          class="relative p-3.5 bg-gradient-to-b from-neutral-800 to-neutral-900 shadow-2xl border-2 border-neutral-700 transition-all rounded-2xl"
          style=${styleMap({
            boxShadow: '0 20px 35px -10px rgba(0,0,0,0.8), inset 0 1px 2px rgba(255,255,255,0.15)',
            ...(screenDisplay.shape === 'square'
              ? {}
              : { borderRadius: displayBorderRadius(screenDisplay, MIN_SIDE * zoomScale + 40) }),
          })}
        >
          <div
            class="relative p-1 bg-black border border-neutral-800 transition-all rounded-lg"
            style=${styleMap(
              screenDisplay.shape === 'square'
                ? {}
                : { borderRadius: displayBorderRadius(screenDisplay, MIN_SIDE * zoomScale + 10) }
            )}
          >
            <div
              class="relative overflow-hidden transition-all bg-black rounded-sm"
              style=${styleMap({
                ...(screenDisplay.shape === 'square'
                  ? {}
                  : { borderRadius: displayBorderRadius(screenDisplay, MIN_SIDE * zoomScale) }),
                width: `${DISPLAY_W * zoomScale}px`,
                height: `${DISPLAY_H * zoomScale}px`,
                filter: `brightness(${brightness}%) contrast(${contrast}%)`,
              })}
            >
              <canvas
                data-role="canvasRef"
                width=${DISPLAY_W}
                height=${DISPLAY_H}
                class="w-full h-full block"
                style=${styleMap({
                  imageRendering: 'pixelated',
                })}
              ></canvas>

              ${
                showPixelGrid &&
                html`<div
                  class="absolute inset-0 pointer-events-none opacity-25"
                  style=${styleMap({
                    backgroundImage:
                      'linear-gradient(to right, rgba(255,255,255,0.3) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.3) 1px, transparent 1px)',
                    backgroundSize: `${zoomScale}px ${zoomScale}px`,
                  })}
                ></div>`
              }

              <div
                class="absolute inset-0 pointer-events-none opacity-15 bg-gradient-to-tr from-transparent via-white to-transparent"
                style=${styleMap({ mixBlendMode: 'overlay' })}
              ></div>
            </div>
          </div>

          <div
            class="absolute -bottom-3 left-1/2 -translate-x-1/2 flex gap-1 px-2 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-[9px] font-mono text-neutral-400"
          >
            <span>GND</span>
            <span>VCC</span>
            <span>SCL</span>
            <span>SDA</span>
            <span>RES</span>
            <span>DC</span>
            <span>BLK</span>
          </div>
        </div>

        <div class="mt-7 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-400 font-mono">
          <span>Scale: ${(zoomScale * 100).toFixed(0)}%</span>
          <span>·</span>
          <span> ${((DISPLAY_W * zoomScale) / 3.78).toFixed(1)} mm on screen </span>
          <span>·</span>
          <span class="text-amber-400 font-semibold"> Target: ${DISPLAY_DESCRIPTION} </span>
        </div>
      </div>

      <div
        class="flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-lg p-2.5"
      >
        <div class="flex items-center gap-2">
          <button
            @click=${() => (this.currentFrame = this.currentFrame > 0 ? this.currentFrame - 1 : totalFrames - 1)}
            class="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded transition-colors"
            title="Previous frame"
          >
            ${icon(SkipBack, 'w-4 h-4')}
          </button>
          <button
            @click=${() => (this.isPlaying = !isPlaying)}
            class="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold rounded-md flex items-center gap-1.5 text-xs transition-colors"
          >
            ${
              isPlaying
                ? html` ${icon(Pause, 'w-3.5 h-3.5')} Pause `
                : html` ${icon(Play, 'w-3.5 h-3.5')} Play `
            }
          </button>
          <button
            @click=${() => (this.currentFrame = (this.currentFrame + 1) % totalFrames)}
            class="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded transition-colors"
            title="Next frame"
          >
            ${icon(SkipForward, 'w-4 h-4')}
          </button>
          <button
            @click=${() => (this.currentFrame = 0)}
            class="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded transition-colors"
            title="Restart"
          >
            ${icon(RotateCcw, 'w-4 h-4')}
          </button>
        </div>

        <div class="flex-1 min-w-[140px] flex items-center gap-2">
          <nlc-slider
            aria-label="Frame"
            size="sm"
            min=${0}
            max=${totalFrames - 1}
            .value=${currentFrame}
            @input=${(e: Event) => {
              this.isPlaying = false;
              this.currentFrame = Number((e.currentTarget as HTMLElementTagNameMap['nlc-slider']).value);
            }}
            class="w-full"
          ></nlc-slider>
          <span class="text-xs font-mono text-slate-400 whitespace-nowrap tabular-nums">
            ${currentFrame + 1}/${totalFrames}
          </span>
        </div>

        <div class="flex items-center gap-2">
          <div class="flex items-center bg-slate-800 rounded p-0.5 text-xs font-mono">
            ${[0.5, 1, 2].map(
              (s) =>
                html`<button
                  @click=${() => (this.speed = s)}
                  class=${`px-2 py-0.5 rounded ${
                    speed === s ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400'
                  }`}
                >
                  ${s}x
                </button>`
            )}
          </div>

          <button
            @click=${() =>
              (this.zoomScale =
                ZOOM_LEVELS[(ZOOM_LEVELS.indexOf(this.zoomScale) + 1) % ZOOM_LEVELS.length] ??
                this.zoomScale)}
            class="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded transition-colors"
            title="Change zoom"
          >
            ${
              zoomScale >= ZOOM_LEVELS[ZOOM_LEVELS.length - 1]
                ? html`${icon(Minimize2, 'w-4 h-4')}`
                : html`${icon(Maximize2, 'w-4 h-4')}`
            }
          </button>

          <button
            @click=${() => (this.showControls = !showControls)}
            class=${`p-1.5 rounded transition-colors ${
              showControls ? 'bg-slate-800 text-amber-400' : 'text-slate-400 hover:text-slate-100'
            }`}
            title="Hardware diagnostics and filters"
          >
            ${icon(Sliders, 'w-4 h-4')}
          </button>
        </div>
      </div>

      ${
        showControls &&
        html`<div class="p-4 bg-slate-900/70 border border-slate-800 rounded-lg flex flex-col gap-4 text-xs">
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label class="text-slate-300 font-medium block mb-1.5"> TFT driver color mode </label>
              <nlc-native-select
                aria-label="TFT driver color mode"
                size="sm"
                .value=${colorMode}
                .data=${COLOR_MODE_OPTIONS}
                @change=${(e: Event) => {
                  const value = (e.currentTarget as HTMLElementTagNameMap['nlc-native-select']).value;
                  const selected = COLOR_MODE_OPTIONS.find((option) => option.value === value);
                  if (selected) this.colorMode = selected.value;
                }}
              ></nlc-native-select>
              <p class="text-[11px] text-slate-400 mt-1">
                Check whether your display driver needs
                <code class="text-amber-400">tft.invertDisplay(true)</code>.
              </p>
            </div>

            <div>
              <div class="flex justify-between text-slate-300 font-medium mb-1.5">
                <span class="flex items-center gap-1">
                  ${icon(Sun, 'w-3.5 h-3.5 text-amber-400')} Backlight (BLK)
                </span>
                <span class="font-mono tabular-nums">${brightness}%</span>
              </div>
              <nlc-slider
                aria-label="Backlight"
                size="sm"
                min=${20}
                max=${150}
                .value=${brightness}
                @input=${(e: Event) => (this.brightness = Number((e.currentTarget as HTMLElementTagNameMap['nlc-slider']).value))}
                class="w-full"
              ></nlc-slider>
            </div>

            <div>
              <div class="flex justify-between text-slate-300 font-medium mb-1.5">
                <span class="flex items-center gap-1">
                  ${icon(Eye, 'w-3.5 h-3.5 text-amber-400')} Panel Contrast
                </span>
                <span class="font-mono tabular-nums">${contrast}%</span>
              </div>
              <nlc-slider
                aria-label="Panel contrast"
                size="sm"
                min=${50}
                max=${180}
                .value=${contrast}
                @input=${(e: Event) => (this.contrast = Number((e.currentTarget as HTMLElementTagNameMap['nlc-slider']).value))}
                class="w-full"
              ></nlc-slider>
            </div>

            <div>
              <label class="text-slate-300 font-medium block mb-1.5"> Pixel Grid & Background </label>
              <div class="flex items-center gap-3">
                <button
                  @click=${() => (this.showPixelGrid = !showPixelGrid)}
                  class=${`flex items-center gap-1 px-2.5 py-1.5 rounded border transition-colors ${
                    showPixelGrid
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ${icon(Grid, 'w-3.5 h-3.5')} Pixel Grid
                </button>

                <div class="flex items-center gap-1">
                  ${['#000000', '#111827', '#1e293b', '#ffffff'].map(
                    (c) =>
                      html`<button
                        @click=${() => (this.bgColor = c)}
                        class=${`w-6 h-6 rounded border transition-all ${
                          bgColor === c ? 'ring-2 ring-amber-500 scale-110' : 'border-slate-700'
                        }`}
                        style=${styleMap({ backgroundColor: c })}
                        title=${`Background ${c}`}
                      ></button>`
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>`
      }
    </div>`;
  }
}

customElements.define('pim-display-simulator', DisplaySimulator);
