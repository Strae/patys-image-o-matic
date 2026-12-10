// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import 'nui.sh.litcomponents/button';
import 'nui.sh.litcomponents/slider';
import 'nui.sh.litcomponents/text-input';
import { html, type PropertyValues } from 'lit';
import { state, query, property } from 'lit/decorators.js';
import { ifDefined } from 'lit/directives/if-defined.js';
import { styleMap } from 'lit/directives/style-map.js';
import { PimElement } from '../ui/pim-element';
import { icon } from '../ui/icon';
import { Sliders, Download, Loader2, Check, Upload, Sparkles, Type, Wand2, Palette } from 'lucide';
import { BannerStyle, ColorFilter, DisplayId, ImageMotionEffect } from '../types';
import {
  DEFAULT_DISPLAY_ID,
  DISPLAYS,
  clipToDisplay,
  displayBorderRadius,
  getDisplay,
} from '../lib/displays';
import { ANIMATION_REGISTRY, generateGif, renderFrame } from '../lib/gifGenerator';
import {
  DEFAULT_BANNER_STYLE,
  bannerFont,
  drawHighContrastSlowBanner,
  getBannerScrollSpeed,
} from '../lib/animations/bannerRenderer';
import { COLOR_FILTER_OPTIONS, EFFECT_OPTIONS, applyPostEffects, applyPreEffects } from '../lib/imageEffects';
import { ensureFontLoaded } from '../lib/bannerFonts';
import { frameWantsStill, stillJpeg, uploadToFrame } from '../lib/frame';
import { AnimatedSource, frameAt, isGifUrl, loadAnimatedGif, suggestedTiming } from '../lib/animatedGif';
import { DISPLAY_H, DISPLAY_RES, DISPLAY_RES_FILE, DISPLAY_W, fitDisplay } from '../lib/target';

import { loadSampleImage, SampleImage, sampleCredit } from '../lib/sampleImages';
import './BannerStyleControls';
import './ColorFilterPicker';
import './SampleGallery';
import './CropTool';

// Anteprima in tempo reale: alla risoluzione della scheda, ridotta se supera i 420 px
const PREVIEW = fitDisplay(Math.min(Math.max(DISPLAY_W, DISPLAY_H), 420));
const PREVIEW_MIN_SIDE = Math.min(PREVIEW.width, PREVIEW.height);
// Oltre questa velocita il testo del banner diventa difficile da leggere sul display
const BANNER_READABLE_SPEED = 90;

export class CustomStudio extends PimElement {
  @property({ attribute: false }) frameReachable = false;
  @state() private selectedAnim: string = 'calibration-pattern';
  @state() private fps: number = 12;
  @state() private durationSec: number = 10.0;
  @state() private colorCount: 16 | 32 | 64 | 128 | 256 = 128;
  @state() private displayShape: DisplayId = DEFAULT_DISPLAY_ID;
  @state() private bgColor: string = '#111827';
  @state() private imageEffect: ImageMotionEffect = 'none';
  @state() private colorFilter: ColorFilter = 'none';
  @state() private enableBanner: boolean = false;
  @state() private bannerText: string = '• PIM • TEMP: 22.4°C • HUMIDITY: 48% • SD OK •';
  @state() private bannerStyle: BannerStyle = DEFAULT_BANNER_STYLE;
  @state() private isGenerating: boolean = false;
  @state() private progress: number = 0;
  @state() private generatedResult: {
    url: string;
    blob: Blob;
    sizeBytes: number;
    filename: string;
  } | null = null;
  @state() private frameSend: {
    state: 'idle' | 'sending' | 'done' | 'error';
    progress: number;
    message: string;
  } = { state: 'idle', progress: 0, message: '' };
  @state() private userUploadedImg: HTMLImageElement | null = null;
  @state() private sourceName: string | null = null;
  @state() private selectedSampleId: string | null = null;
  @state() private sourceCredit: string | null = null;
  @state() private presetImageTick = 0;
  @state() private animated: AnimatedSource | null = null;
  @state() private animatedLoading = false;
  @state() private cropSource: {
    image: HTMLImageElement;
    name: string;
    fromUpload: boolean; // false: ritaglio dell'immagine attiva (ne conserva il credito)
  } | null = null;
  @query('[data-role="fileInputRef"]') private fileInputRef!: HTMLInputElement | null;
  private animatedRequest = 0;
  @query('[data-role="previewCanvasRef"]') private previewCanvasRef!: HTMLCanvasElement | null;

  private stopPreview?: () => void;

  connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }

  disconnectedCallback() {
    this.stopPreview?.();
    this.stopPreview = undefined;
    this.animatedRequest++;
    super.disconnectedCallback();
  }

  protected firstUpdated() {
    void ensureFontLoaded(bannerFont(DEFAULT_BANNER_STYLE)).then(() => this.requestUpdate());
  }

  protected updated(changed: PropertyValues) {
    if (changed.has('selectedAnim')) {
      const url = ANIMATION_REGISTRY[this.selectedAnim]?.meta.imageUrl;
      if (url)
        void loadSampleImage(url)
          .then(() => this.presetImageTick++)
          .catch(() => undefined);
    }
    const previewInputs = [
      'selectedAnim',
      'fps',
      'durationSec',
      'displayShape',
      'bgColor',
      'userUploadedImg',
      'animated',
      'enableBanner',
      'bannerText',
      'bannerStyle',
      'imageEffect',
      'colorFilter',
    ];
    if (this.isConnected && (!this.stopPreview || previewInputs.some((key) => changed.has(key)))) {
      this.restartPreview();
    }
  }

  private restartPreview() {
    this.stopPreview?.();
    const {
      selectedAnim,
      fps,
      durationSec,
      displayShape,
      bgColor,
      userUploadedImg,
      animated,
      enableBanner,
      bannerText,
      bannerStyle,
      imageEffect,
      colorFilter,
    } = this;
    const totalFrames = Math.max(2, Math.round(fps * durationSec));
    const loopDurationSec = totalFrames / fps;
    let frame = 0;
    let lastTime = performance.now();
    let animId: number;

    const canvas = this.previewCanvasRef;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const interval = 1000 / fps;

    const loop = (now: number) => {
      if (now - lastTime >= interval) {
        lastTime = now;
        frame = (frame + 1) % totalFrames;
        const timeSec = frame / fps;
        const animProgress = totalFrames > 1 ? frame / totalFrames : 0;

        if (userUploadedImg) {
          ctx.save();
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, DISPLAY_W, DISPLAY_H);
          clipToDisplay(ctx, displayShape);
          const source = animated ? frameAt(animated, timeSec) : userUploadedImg;
          const scale = Math.max(DISPLAY_W / source.width, DISPLAY_H / source.height);
          const x = (DISPLAY_W - source.width * scale) / 2;
          const y = (DISPLAY_H - source.height * scale) / 2;

          ctx.save();
          applyPreEffects(ctx, imageEffect, colorFilter, animProgress);
          ctx.drawImage(source, x, y, source.width * scale, source.height * scale);
          ctx.restore();

          applyPostEffects(ctx, imageEffect, colorFilter, animProgress, displayShape);

          if (enableBanner) {
            drawHighContrastSlowBanner(ctx, timeSec, loopDurationSec, bannerText, bannerStyle);
          }
          ctx.restore();
        } else {
          ctx.save();
          applyPreEffects(ctx, imageEffect, colorFilter, animProgress);
          renderFrame(
            selectedAnim,
            ctx,
            frame,
            totalFrames,
            timeSec,
            loopDurationSec,
            bgColor,
            displayShape,
            bannerText,
            false
          );
          ctx.restore();

          applyPostEffects(ctx, imageEffect, colorFilter, animProgress, displayShape);

          if (enableBanner) {
            drawHighContrastSlowBanner(ctx, timeSec, loopDurationSec, bannerText, bannerStyle);
          }
        }
      }
      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    this.stopPreview = () => cancelAnimationFrame(animId);
  }

  protected render() {
    const {
      frameReachable,
      selectedAnim,
      fps,
      durationSec,
      colorCount,
      displayShape,
      bgColor,
      imageEffect,
      colorFilter,
      enableBanner,
      bannerText,
      bannerStyle,
      isGenerating,
      progress,
      generatedResult,
      frameSend,
      userUploadedImg,
      sourceName,
      selectedSampleId,
      sourceCredit,
      presetImageTick,
      animated,
      animatedLoading,
      cropSource,
    } = this;

    const handleSendToFrame = async () => {
      if (!generatedResult) return;
      this.frameSend = { state: 'sending', progress: 0, message: '' };
      try {
        // The watch shows still images only: it gets the first frame as a JPEG
        const still = await frameWantsStill();
        const blob = still ? await stillJpeg(generatedResult.blob, DISPLAY_W, DISPLAY_H) : generatedResult.blob;
        const filename = still ? generatedResult.filename.replace(/\.gif$/i, '.jpg') : generatedResult.filename;
        await uploadToFrame(blob, filename, (p) => (this.frameSend = { state: 'sending', progress: p, message: '' }));
        this.frameSend = {
          state: 'done',
          progress: 1,
          message: still ? 'Saved on the watch: choose it in Galleria.' : 'Sent and playing on the frame.',
        };
      } catch (err) {
        this.frameSend = {
          state: 'error',
          progress: 0,
          message: err instanceof Error ? err.message : 'Could not send to the frame.',
        };
      }
    };

    const stopAnimated = () => {
      this.animatedRequest++;
      this.animated = null;
      this.animatedLoading = false;
    };

    const startAnimated = (url: string) => {
      const request = ++this.animatedRequest;
      this.animated = null;
      if (!isGifUrl(url)) {
        this.animatedLoading = false;
        return;
      }
      this.animatedLoading = true;
      loadAnimatedGif(url)
        .then((source) => {
          if (request !== this.animatedRequest) return;
          this.animated = source;
          if (source) {
            // Durata e FPS che chiudono il loop della GIF senza salti
            const timing = suggestedTiming(source);
            this.durationSec = timing.durationSec;
            this.fps = timing.fps;
          }
        })
        .catch((err) => console.error('Could not decode animated GIF. Using the first frame:', err))
        .finally(() => {
          if (request === this.animatedRequest) this.animatedLoading = false;
        });
    };

    const clearUserImage = () => {
      stopAnimated();
      this.userUploadedImg = null;
      this.sourceName = null;
      this.selectedSampleId = null;
      this.sourceCredit = null;
      if (this.fileInputRef) this.fileInputRef.value = '';
    };

    const handleSelectSample = (sample: SampleImage) => {
      loadSampleImage(sample.url)
        .then((img) => {
          this.userUploadedImg = img;
          this.sourceName = sample.id.slice(sample.id.lastIndexOf('/') + 1).replace(/[^a-zA-Z0-9_-]+/g, '_');
          this.selectedSampleId = sample.id;
          this.sourceCredit = sampleCredit(sample) ?? null;
          startAnimated(sample.url);
        })
        .catch((err) => console.error(err));
    };
    const totalFrames = Math.max(2, Math.round(fps * durationSec));
    const loopDurationSec = totalFrames / fps;
    const bannerSpeed = getBannerScrollSpeed(bannerText, loopDurationSec, bannerStyle);

    // Sorgente delle miniature dei filtri: foto caricata o primo frame dell'animazione
    const drawFilterSource = (ctx: CanvasRenderingContext2D) => {
      if (userUploadedImg) {
        const scale = Math.max(DISPLAY_W / userUploadedImg.width, DISPLAY_H / userUploadedImg.height);
        const w = userUploadedImg.width * scale;
        const h = userUploadedImg.height * scale;
        ctx.drawImage(userUploadedImg, (DISPLAY_W - w) / 2, (DISPLAY_H - h) / 2, w, h);
      } else {
        renderFrame(
          selectedAnim,
          ctx,
          0,
          totalFrames,
          0,
          loopDurationSec,
          bgColor,
          DEFAULT_DISPLAY_ID,
          undefined,
          false
        );
      }
    };
    const filterSourceKey = userUploadedImg
      ? userUploadedImg.src.slice(-64)
      : `${selectedAnim}|${bgColor}|${presetImageTick}`;

    const handleGenerate = async () => {
      this.isGenerating = true;
      this.progress = 0;
      this.generatedResult = null;
      this.frameSend = { state: 'idle', progress: 0, message: '' };

      try {
        const res = await generateGif(
          userUploadedImg ? 'custom-photo' : selectedAnim,
          {
            fps,
            durationSec,
            colorCount,
            bgColor,
            displayShape,
            customBannerText: enableBanner ? bannerText : undefined,
            customImage: userUploadedImg,
            animatedSource: animated,
            enableBanner: enableBanner,
            imageEffect: imageEffect,
            colorFilter,
            bannerStyle,
          },
          (p) => (this.progress = Math.round(p * 100))
        );

        const effectSuffix =
          (imageEffect !== 'none' ? `_${imageEffect}` : '') +
          (colorFilter !== 'none' ? `_${colorFilter}` : '');
        const baseName = userUploadedImg ? (sourceName ?? 'custom-image') : selectedAnim;
        const filename = `${baseName}${effectSuffix}_${DISPLAY_RES_FILE}_${durationSec}s_${fps}fps_${colorCount}col.gif`;

        this.generatedResult = {
          url: res.dataUrl,
          blob: res.blob,
          sizeBytes: res.sizeBytes,
          filename,
        };
      } catch (err) {
        console.error(err);
      } finally {
        this.isGenerating = false;
      }
    };

    const handleCropped = (img: HTMLImageElement, name: string) => {
      stopAnimated(); // il ritaglio produce un'immagine statica
      if (cropSource?.fromUpload) {
        this.sourceCredit = null;
        this.selectedSampleId = null;
        this.enableBanner = true;
      }
      this.userUploadedImg = img;
      this.sourceName = name;
      this.cropSource = null;
    };

    const handleFileUpload = (e: Event) => {
      const file = (e.currentTarget as HTMLInputElement).files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => (this.cropSource = { image: img, name: file.name, fromUpload: true });
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
      (e.currentTarget as HTMLInputElement).value = '';
    };

    return html`<div
      class="bg-[#11141c] border border-slate-800 rounded-xl p-5 shadow-xl flex flex-col gap-6"
    >
      ${
        cropSource &&
        html`<pim-crop-tool
          .image=${cropSource.image}
          .name=${cropSource.name}
          .onCancel=${() => (this.cropSource = null)}
          .onUse=${handleCropped}
        ></pim-crop-tool>`
      }
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 class="text-base font-semibold text-slate-100 flex items-center gap-2">
            ${icon(Sliders, 'w-5 h-5 text-amber-500')} GIF Studio ${DISPLAY_RES} &amp; Banner Ticker
          </h2>
          <p class="text-xs text-slate-400 mt-0.5">
            Adjust the frame rate, duration, palette, and scrolling banner for your display.
          </p>
        </div>

        <div class="flex items-center gap-2">
          <input
            type="file"
            data-role="fileInputRef"
            @change=${handleFileUpload}
            accept="image/*"
            class="hidden"
          />
          <button
            @click=${() => this.fileInputRef?.click()}
            class="px-3 py-1.5 text-xs bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            ${icon(Upload, 'w-3.5 h-3.5 text-amber-400')} Upload an image (${DISPLAY_RES} crop)
          </button>
          ${
            userUploadedImg &&
            html`<button
              @click=${clearUserImage}
              class="px-2.5 py-1.5 text-xs text-red-400 hover:text-red-300 bg-red-950/40 rounded border border-red-800/50 cursor-pointer"
              title="Remove uploaded image and return to presets"
            >
              Clear image
            </button>`
          }
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div class="lg:col-span-7 flex flex-col gap-4">
          <pim-sample-gallery
            .selectedId=${userUploadedImg ? selectedSampleId : null}
            .onSelect=${handleSelectSample}
          ></pim-sample-gallery>

          ${
            userUploadedImg
              ? html`<div
                  class="bg-amber-500/10 border border-amber-500/40 rounded-lg p-3 flex items-center justify-between gap-3"
                >
                  <div class="flex items-center gap-2.5">
                    <div
                      class="w-8 h-8 rounded-md bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0"
                    >
                      ${icon(Sparkles, 'w-4 h-4 text-amber-400')}
                    </div>
                    <div>
                      <div class="text-xs font-semibold text-amber-300">
                        Active image: ${sourceName ?? 'custom image'}
                      </div>
                      ${sourceCredit && html`<p class="text-[11px] text-slate-400">${sourceCredit}</p>`}
                      <div class="text-[11px] text-slate-300">
                        The GIF uses a ${DISPLAY_RES} crop and your banner settings.
                      </div>
                      ${
                        animatedLoading &&
                        html`<div class="text-[11px] text-amber-300 flex items-center gap-1.5 mt-0.5">
                          ${icon(Loader2, 'w-3 h-3 animate-spin')} Decoding GIF frames…
                        </div>`
                      }
                      ${
                        animated &&
                        html`<div class="text-[11px] text-emerald-300 mt-0.5">
                          Animated GIF: ${animated.sourceFrameCount} frame,
                          ${(animated.durationMs / 1000).toFixed(2)} s. Effects, filters, and banners apply to
                          every frame. The Studio matches the source timing.
                        </div>`
                      }
                    </div>
                  </div>
                  <button
                    @click=${() =>
                      userUploadedImg &&
                      (this.cropSource = {
                        image: userUploadedImg,
                        name: sourceName ?? 'image',
                        fromUpload: false,
                      })}
                    class="text-xs px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-700 rounded transition-colors whitespace-nowrap cursor-pointer"
                    title=${ifDefined(animated ? 'Cropping keeps a single still frame' : undefined)}
                  >
                    ${animated ? 'Crop to a still image' : 'Crop'}
                  </button>
                  <button
                    @click=${clearUserImage}
                    class="text-xs px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Use a library preset
                  </button>
                </div>`
              : html`<div>
                  <label class="text-xs font-semibold text-slate-300 block mb-2">
                    Choose a library preset
                  </label>
                  <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    ${Object.entries(ANIMATION_REGISTRY).map(
                      ([id, item]) =>
                        html`<button
                          @click=${() => {
                            this.selectedAnim = id;
                            this.durationSec = item.meta.durationSec;
                            this.fps = item.meta.defaultFps;
                            this.bgColor = item.meta.recommendedBg;
                            this.enableBanner = Boolean(item.meta.hasBanner);
                          }}
                          class=${`text-left p-2.5 rounded-lg border text-xs transition-all ${
                            selectedAnim === id
                              ? 'bg-amber-500/10 border-amber-500/80 text-amber-300 font-medium'
                              : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <div class="font-semibold truncate">${item.meta.title}</div>
                          <div class="text-[10px] text-slate-500 mt-0.5">
                            ${item.meta.durationSec}s · ${item.meta.subject}
                          </div>
                        </button>`
                    )}
                  </div>
                </div>`
          }

          <div class="bg-slate-900/70 p-3.5 rounded-lg border border-slate-800 flex flex-col gap-2.5">
            <div class="flex items-center justify-between">
              <label class="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                ${icon(Wand2, 'w-4 h-4 text-amber-400')} Image Effects
              </label>
              ${
                imageEffect !== 'none' &&
                html`<button
                  @click=${() => (this.imageEffect = 'none')}
                  class="text-[11px] text-amber-400 hover:text-amber-300 font-mono cursor-pointer"
                >
                  Reset to still image
                </button>`
              }
            </div>

            <p class="text-[11px] text-slate-400">
              Lightweight effects change fewer pixels and produce smaller GIFs. Full-frame effects such as
              zoom and hue cycling increase file size.
            </p>

            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              ${EFFECT_OPTIONS.map((eff) => {
                const isSelected = imageEffect === eff.id;
                return html`<button
                  @click=${() => (this.imageEffect = eff.id)}
                  class=${`p-2.5 rounded-lg border text-left transition-all cursor-pointer flex flex-col justify-between ${
                    isSelected
                      ? 'bg-amber-500/15 border-amber-500 text-amber-300 ring-1 ring-amber-500/40 shadow-sm'
                      : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-850'
                  }`}
                >
                  <div class="flex items-center justify-between gap-1 mb-1">
                    <span class="font-semibold text-xs text-slate-200 truncate">${eff.name}</span>
                    <span
                      class="text-[9px] font-mono px-1 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0"
                    >
                      ${eff.tag}
                    </span>
                  </div>
                  <span class="text-[10px] text-slate-500 line-clamp-2"> ${eff.description} </span>
                </button>`;
              })}
            </div>
          </div>

          <div class="bg-slate-900/70 p-3.5 rounded-lg border border-slate-800 flex flex-col gap-2.5">
            <div class="flex items-center justify-between">
              <label class="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                ${icon(Palette, 'w-4 h-4 text-amber-400')} Color Filter
                ${
                  colorFilter !== 'none' &&
                  html`<span class="text-[11px] font-normal text-amber-300">
                    · ${COLOR_FILTER_OPTIONS.find((f) => f.id === colorFilter)?.name}
                  </span>`
                }
              </label>
              ${
                colorFilter !== 'none' &&
                html`<button
                  @click=${() => (this.colorFilter = 'none')}
                  class="text-[11px] text-amber-400 hover:text-amber-300 font-mono cursor-pointer"
                >
                  Reset
                </button>`
              }
            </div>
            <p class="text-[11px] text-slate-400">Color filters work with every effect and add no motion.</p>
            <pim-color-filter-picker
              .value=${colorFilter}
              .onChange=${(value: ColorFilter) => {
                this.colorFilter = value;
              }}
              .drawSource=${drawFilterSource}
              .sourceKey=${filterSourceKey}
            ></pim-color-filter-picker>
          </div>

          <div class="bg-slate-900/70 p-3.5 rounded-lg border border-slate-800 flex flex-col gap-2.5">
            <div class="flex items-center justify-between">
              <label class="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                ${icon(Type, 'w-4 h-4 text-amber-400')} Scrolling Banner
              </label>
              <button
                @click=${() => (this.enableBanner = !enableBanner)}
                class=${`px-2.5 py-1 text-xs rounded border transition-colors ${
                  enableBanner
                    ? 'bg-amber-500 text-slate-950 font-bold border-amber-500'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                ${enableBanner ? 'On' : 'Off'}
              </button>
            </div>

            ${
              enableBanner &&
              html`<div class="flex flex-col gap-1.5">
                <nlc-text-input
                  label="Banner text"
                  size="sm"
                  .value=${bannerText}
                  @input=${(e: Event) => (this.bannerText = (e.currentTarget as HTMLElementTagNameMap['nlc-text-input']).value ?? '')}
                  placeholder="Enter banner text"
                ></nlc-text-input>
                <span
                  class=${`text-[11px] ${bannerSpeed > BANNER_READABLE_SPEED ? 'text-amber-400' : 'text-slate-500'}`}
                >
                  Scroll speed: ${Math.round(bannerSpeed)} px/s (full text in
                  ${(loopDurationSec - 0.25).toFixed(2)}s + 0.25s pause)
                  ${bannerSpeed > BANNER_READABLE_SPEED && ' · Shorten the text or increase the loop duration to improve readability'}
                </span>
                <pim-banner-style-controls
                  .bannerStyle=${bannerStyle}
                  .onChange=${(value: BannerStyle) => {
                    this.bannerStyle = value;
                  }}
                ></pim-banner-style-controls>
              </div>`
            }
          </div>

          <div
            class="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-900/60 p-3.5 rounded-lg border border-slate-800"
          >
            <div>
              <div class="flex justify-between text-xs text-slate-300 font-medium mb-1.5">
                <span>Loop duration (up to 12 s)</span>
                <span class="font-mono text-amber-400 tabular-nums">${durationSec}s</span>
              </div>
              <nlc-slider
                aria-label="Loop duration"
                size="sm"
                min=${1.0}
                max=${12.0}
                step=${0.5}
                .value=${durationSec}
                @input=${(e: Event) => (this.durationSec = Number((e.currentTarget as HTMLElementTagNameMap['nlc-slider']).value))}
                class="w-full"
              ></nlc-slider>
              <span class="text-[10px] text-slate-400 mt-1 block"> ${totalFrames} frames (${fps} FPS) </span>
            </div>

            <div>
              <div class="flex justify-between text-xs text-slate-300 font-medium mb-1.5">
                <span>Frame rate (FPS)</span>
                <span class="font-mono text-amber-400 tabular-nums">${fps} FPS</span>
              </div>
              <nlc-slider
                aria-label="Frame rate"
                size="sm"
                min=${10}
                max=${30}
                step=${1}
                .value=${fps}
                @input=${(e: Event) => (this.fps = Number((e.currentTarget as HTMLElementTagNameMap['nlc-slider']).value))}
                class="w-full"
              ></nlc-slider>
              <span class="text-[10px] text-slate-500 mt-1 block">
                Use 15 FPS for smooth text scrolling
              </span>
            </div>
          </div>

          <div class="bg-slate-900/60 p-3.5 rounded-lg border border-slate-800">
            <div class="flex items-center justify-between mb-2">
              <label class="text-xs font-semibold text-slate-300"> Color Palette </label>
              <span class="text-[11px] font-mono text-slate-400">
                Estimated size:
                ~${Math.round((totalFrames * DISPLAY_W * DISPLAY_H * (colorCount <= 64 ? 0.35 : 0.6)) / 1024 / 20)}
                KB
              </span>
            </div>
            <div class="grid grid-cols-5 gap-2">
              ${([16, 32, 64, 128, 256] as const).map(
                (count) =>
                  html`<button
                    @click=${() => (this.colorCount = count)}
                    class=${`py-1.5 text-xs font-mono rounded border transition-colors ${
                      colorCount === count
                        ? 'bg-amber-500 text-slate-950 font-bold border-amber-500'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    ${count} colors
                  </button>`
              )}
            </div>
          </div>

          <div
            class="flex flex-wrap items-center justify-between gap-4 bg-slate-900/60 p-3.5 rounded-lg border border-slate-800"
          >
            <div>
              <span class="text-xs font-medium text-slate-300 block mb-1">
                Display Shape <span class="text-slate-500 font-normal">(config/displays.json)</span>
              </span>
              <div class="flex flex-wrap gap-2">
                ${DISPLAYS.map(
                  (display) =>
                    html`<button
                      @click=${() => (this.displayShape = display.id)}
                      title=${[display.controller, display.description].filter(Boolean).join(' · ')}
                      class=${`px-3 py-1 text-xs rounded border ${
                        displayShape === display.id
                          ? 'bg-slate-800 text-amber-400 border-amber-500/50'
                          : 'bg-slate-900 text-slate-400 border-slate-800'
                      }`}
                    >
                      ${display.label}
                      ${display.controller && html`<span class="text-slate-500"> · ${display.controller}</span>`}
                    </button>`
                )}
              </div>
            </div>

            <div>
              <span class="text-xs font-medium text-slate-300 block mb-1"> Frame background </span>
              <div class="flex items-center gap-1.5">
                ${['#000000', '#111827', '#1e293b', '#261b17', '#ffffff'].map(
                  (c) =>
                    html`<button
                      @click=${() => (this.bgColor = c)}
                      class=${`w-6 h-6 rounded border ${
                        bgColor === c ? 'ring-2 ring-amber-500 scale-110' : 'border-slate-700'
                      }`}
                      style=${styleMap({ backgroundColor: c })}
                    ></button>`
                )}
              </div>
            </div>
          </div>

          <nlc-button
            block
            class="pim-generate w-full mt-1"
            ?disabled=${isGenerating}
            @click=${handleGenerate}
          >
            ${
              isGenerating
                ? html` ${icon(Loader2, 'w-4 h-4 animate-spin')} Generating GIF… (${progress}%) `
                : userUploadedImg
                  ? html`
                      ${icon(Sparkles, 'w-4 h-4')} Generate GIF from image
                      ${imageEffect !== 'none' && `+ ${EFFECT_OPTIONS.find((e) => e.id === imageEffect)?.name} `}(${DISPLAY_RES}
                      · ${durationSec}s · ${fps} FPS)
                    `
                  : html`
                      ${icon(Sparkles, 'w-4 h-4')} Generate GIF
                      ${imageEffect !== 'none' && `+ ${EFFECT_OPTIONS.find((e) => e.id === imageEffect)?.name} `}(${DISPLAY_RES}
                      · ${durationSec}s · ${fps} FPS)
                    `
            }
          </nlc-button>
        </div>

        <div
          class="lg:col-span-5 flex flex-col items-center justify-center bg-[#0a0a0f] p-5 rounded-lg border border-slate-800/80"
        >
          <span class="text-xs text-slate-400 font-mono mb-3"> Live Preview (${DISPLAY_RES} px) </span>

          <div
            class="p-2 bg-neutral-900 border-2 border-neutral-700 shadow-xl overflow-hidden rounded-xl"
            style=${styleMap(getDisplay(displayShape).shape === 'square' ? {} : { borderRadius: displayBorderRadius(getDisplay(displayShape), PREVIEW_MIN_SIDE + 20) })}
          >
            <div
              class="bg-black overflow-hidden flex items-center justify-center rounded-md"
              style=${styleMap({
                width: `${PREVIEW.width}px`,
                height: `${PREVIEW.height}px`,
                ...(getDisplay(displayShape).shape === 'square'
                  ? {}
                  : { borderRadius: displayBorderRadius(getDisplay(displayShape), PREVIEW_MIN_SIDE) }),
              })}
            >
              <canvas
                data-role="previewCanvasRef"
                width=${DISPLAY_W}
                height=${DISPLAY_H}
                class="w-full h-full block"
                style=${styleMap({ imageRendering: 'pixelated' })}
              ></canvas>
            </div>
          </div>

          <div class="mt-4 flex flex-col items-center gap-1.5 text-center">
            <span class="text-xs text-slate-400 font-mono">
              Resolution: <strong class="text-slate-200">${DISPLAY_RES} px</strong> · ${fps} FPS
            </span>
            <div class="flex flex-wrap items-center justify-center gap-1.5 text-[10px]">
              <span
                class=${`px-2 py-0.5 rounded border font-mono ${
                  imageEffect !== 'none'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                Effect: ${EFFECT_OPTIONS.find((e) => e.id === imageEffect)?.name}
              </span>
              <span
                class=${`px-2 py-0.5 rounded border font-mono ${
                  enableBanner
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                    : 'bg-slate-800 text-slate-500 border-slate-700'
                }`}
              >
                Banner: ${enableBanner ? 'On' : 'Off'}
              </span>
            </div>
          </div>

          ${
            generatedResult &&
            html`<div
              class="mt-4 w-full bg-emerald-950/40 border border-emerald-800/60 p-3.5 rounded-lg flex flex-col gap-2"
            >
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                  ${icon(Check, 'w-4 h-4 text-emerald-400')} GIF ready to download
                </span>
                <span class="text-[11px] font-mono text-emerald-400 tabular-nums">
                  ${(generatedResult.sizeBytes / 1024).toFixed(1)} KB
                </span>
              </div>
              <p class="text-[11px] text-slate-300 font-mono truncate">${generatedResult.filename}</p>
              <a
                href=${generatedResult.url}
                download=${generatedResult.filename}
                class="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded-md flex items-center justify-center gap-1.5 transition-colors shadow"
              >
                ${icon(Download, 'w-4 h-4')} Download GIF (${(generatedResult.sizeBytes / 1024).toFixed(1)}
                KB)
              </a>
              ${
                frameReachable &&
                html`
                  <nlc-button
                    block
                    size="sm"
                    class="w-full"
                    ?disabled=${frameSend.state === 'sending'}
                    @click=${handleSendToFrame}
                  >
                    ${
                      frameSend.state === 'sending'
                        ? html`
                            ${icon(Loader2, 'w-4 h-4 animate-spin')} Sending to frame…
                            ${Math.round(frameSend.progress * 100)}%
                          `
                        : html` ${icon(Upload, 'w-4 h-4')} Send to frame `
                    }
                  </nlc-button>
                  <p
                    role="status"
                    class=${`text-[11px] min-h-[1.1em] ${frameSend.state === 'error' ? 'text-red-400' : 'text-emerald-300'}`}
                  >
                    ${frameSend.message}
                  </p>
                `
              }
            </div>`
          }
        </div>
      </div>
    </div>`;
  }
}

customElements.define('pim-custom-studio', CustomStudio);
