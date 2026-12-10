// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import 'nui.sh.litcomponents/button';
import { html, type PropertyValues } from 'lit';
import { state } from 'lit/decorators.js';
import { PimElement } from './ui/pim-element';
import { icon } from './ui/icon';
import { Sliders, Cpu, Monitor, FileArchive, Loader2, Check, Send } from 'lucide';
import './components/DisplaySimulator';
import './components/GifCard';
import './components/CustomStudio';
import './components/HardwareHelperModal';
import { renderCreditsPage } from './components/CreditsPage';
import { ANIMATION_REGISTRY } from './lib/gifGenerator';
import { exportAllGifsAsZip } from './lib/zipExporter';
import { frameIsReachable } from './lib/frame';
import {
  APP_NAME,
  APP_SUBTITLE,
  APP_TITLE,
  DISPLAY_DESCRIPTION,
  DISPLAY_RES,
  DISPLAY_RES_FILE,
} from './lib/target';

// Pagine dell'app, raggiungibili anche dall'indirizzo (#libreria, #studio, #simulatore, #crediti)
type Tab = 'suite' | 'studio' | 'simulator' | 'credits';
const TAB_HASH: Record<Tab, string> = {
  suite: 'library',
  studio: 'studio',
  simulator: 'simulator',
  credits: 'credits',
};

const LEGACY_TABS = new Map<string, Tab>([
  ['libreria', 'suite'],
  ['simulatore', 'simulator'],
  ['crediti', 'credits'],
]);

function tabFromHash(): Tab {
  const hash = window.location.hash.slice(1);
  return (
    (Object.keys(TAB_HASH) as Tab[]).find((tab) => TAB_HASH[tab] === hash) ?? LEGACY_TABS.get(hash) ?? 'suite'
  );
}

export class App extends PimElement {
  @state() private frameReachable: boolean = false;
  @state() private selectedAnimationId: string = 'calibration-pattern';
  @state() private activeTab: Tab = tabFromHash();
  @state() private isModalOpen: boolean = false;
  @state() private modalTargetId: string = 'calibration-pattern';
  @state() private modalTargetTitle: string = `Calibration Pattern ${DISPLAY_RES}`;
  @state() private isZipping: boolean = false;
  @state() private zipProgress: { current: number; total: number; name: string } | null = null;
  @state() private zipSuccess: boolean = false;

  private frameRequest?: AbortController;
  private readonly onHashChange = () => {
    this.activeTab = tabFromHash();
  };

  connectedCallback() {
    super.connectedCallback();
    this.onHashChange();
    window.addEventListener('hashchange', this.onHashChange);
    const request = new AbortController();
    this.frameRequest = request;
    void frameIsReachable(request.signal).then((reachable) => {
      if (!request.signal.aborted) this.frameReachable = reachable;
    });
  }

  disconnectedCallback() {
    window.removeEventListener('hashchange', this.onHashChange);
    this.frameRequest?.abort();
    super.disconnectedCallback();
  }

  protected updated(changed: PropertyValues) {
    if (changed.has('activeTab')) {
      const hash = `#${TAB_HASH[this.activeTab]}`;
      if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    }
  }

  protected render() {
    const {
      frameReachable,
      selectedAnimationId,
      activeTab,
      isModalOpen,
      modalTargetId,
      modalTargetTitle,
      isZipping,
      zipProgress,
      zipSuccess,
    } = this;

    const handleOpenCode = (id: string, title: string) => {
      this.modalTargetId = id;
      this.modalTargetTitle = title;
      this.isModalOpen = true;
    };

    const handleDownloadAllZip = async () => {
      this.isZipping = true;
      this.zipSuccess = false;
      try {
        const blob = await exportAllGifsAsZip((current, total, name) => {
          this.zipProgress = { current, total, name };
        });

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `iot_display_${DISPLAY_RES_FILE}_gifs.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        this.zipSuccess = true;
        setTimeout(() => (this.zipSuccess = false), 3000);
      } catch (err) {
        console.error('Could not create ZIP:', err);
      } finally {
        this.isZipping = false;
        this.zipProgress = null;
      }
    };

    const animations = Object.values(ANIMATION_REGISTRY);

    return html`<div
      class="min-h-screen bg-[#0c0e14] text-slate-100 flex flex-col selection:bg-amber-500 selection:text-slate-950"
    >
      <header
        class="sticky top-0 z-40 bg-[#0c0e14]/90 backdrop-blur-md border-b border-slate-800/80 px-6 py-3.5"
      >
        <div class="max-w-7xl mx-auto flex items-center justify-between gap-8">
          <div class="flex items-center gap-2.5 min-w-0">
            <div
              class="w-8 h-8 rounded-lg bg-amber-500 flex items-center justify-center text-slate-950 font-bold shadow-md shadow-amber-500/20"
            >
              ${icon(Cpu, 'w-5 h-5')}
            </div>
            <a href="./" class="min-w-0 flex flex-col leading-tight" title=${APP_TITLE}>
              <span class="text-base font-bold tracking-tight text-slate-100 truncate">${APP_NAME}</span>
              <span class="text-[11px] font-mono text-amber-400/90 truncate">${APP_SUBTITLE}</span>
            </a>
          </div>

          <nav class="hidden md:flex items-center gap-6 text-xs font-medium text-slate-400">
            <button
              @click=${() => (this.activeTab = 'suite')}
              class=${`hover:text-slate-100 transition-colors whitespace-nowrap ${
                activeTab === 'suite' ? 'text-amber-400 font-semibold' : ''
              }`}
            >
              GIF Library (${Object.keys(ANIMATION_REGISTRY).length} files)
            </button>
            <button
              @click=${() => (this.activeTab = 'studio')}
              class=${`hover:text-slate-100 transition-colors whitespace-nowrap ${
                activeTab === 'studio' ? 'text-amber-400 font-semibold' : ''
              }`}
            >
              Studio
            </button>
            <button
              @click=${() => (this.activeTab = 'simulator')}
              class=${`hover:text-slate-100 transition-colors whitespace-nowrap ${
                activeTab === 'simulator' ? 'text-amber-400 font-semibold' : ''
              }`}
            >
              Display Simulator
            </button>
            <button
              @click=${() => (this.activeTab = 'credits')}
              class=${`hover:text-slate-100 transition-colors whitespace-nowrap ${
                activeTab === 'credits' ? 'text-amber-400 font-semibold' : ''
              }`}
            >
              Credits &amp; Privacy
            </button>
            <button
              @click=${() => handleOpenCode(selectedAnimationId, 'PIM firmware')}
              class="text-amber-400 hover:text-amber-300 transition-colors flex items-center gap-1.5 whitespace-nowrap font-medium"
            >
              ${icon(Send, 'w-3.5 h-3.5')} Frame firmware
            </button>
          </nav>

          <div class="flex items-center gap-3 shrink-0">
            ${
              frameReachable &&
              html`<a
                href="/carousel"
                class="px-3 py-2 text-xs font-semibold rounded-lg border border-amber-500/60 text-amber-300 hover:bg-amber-500/10 transition-colors whitespace-nowrap"
              >
                Frame carousel
              </a>`
            }
            <nlc-button
              size="sm"
              class="shrink-0"
              ?disabled=${isZipping}
              color=${zipSuccess ? 'success' : 'primary'}
              @click=${handleDownloadAllZip}
            >
              ${
                isZipping
                  ? html`
                      ${icon(Loader2, 'w-3.5 h-3.5 animate-spin')}
                      <span> Creating ZIP (${zipProgress?.current}/${zipProgress?.total})... </span>
                    `
                  : zipSuccess
                    ? html`
                        ${icon(Check, 'w-3.5 h-3.5')}
                        <span>ZIP downloaded</span>
                      `
                    : html`
                        ${icon(FileArchive, 'w-3.5 h-3.5')}
                        <span>Download all GIFs (.zip)</span>
                      `
              }
            </nlc-button>
          </div>
        </div>
      </header>

      <main class="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex flex-col gap-8 flex-1">
        <section class="bg-[#11141c] border border-slate-800 rounded-xl p-4 shadow-sm">
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div
              class="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-800"
            >
              <div class="flex flex-col gap-0.5 px-2">
                <span class="text-[11px] text-slate-400 font-medium">Hardware Target</span>
                <span
                  class="text-xs font-bold font-mono text-amber-400 leading-snug break-words"
                  title=${DISPLAY_DESCRIPTION}
                >
                  ${DISPLAY_DESCRIPTION}
                </span>
                <span class="text-[10px] text-slate-400">Selected at build time</span>
              </div>
              <div class="flex flex-col gap-0.5 px-2 pt-2 sm:pt-0">
                <span class="text-[11px] text-slate-400 font-medium">Resolution</span>
                <span class="text-xs font-bold font-mono text-slate-100 tabular-nums">
                  ${DISPLAY_RES.replace('×', ' × ')} Pixel
                </span>
                <span class="text-[10px] text-slate-400">Native display size</span>
              </div>
              <div class="flex flex-col gap-0.5 px-2 pt-2 sm:pt-0">
                <span class="text-[11px] text-slate-400 font-medium">GIF loop duration</span>
                <span class="text-xs font-bold font-mono text-emerald-400 tabular-nums">10 seconds</span>
                <span class="text-[10px] text-slate-400">Sample banner loops</span>
              </div>
              <div class="flex flex-col gap-0.5 px-2 pt-2 sm:pt-0">
                <span class="text-[11px] text-slate-400 font-medium">Banner Ticker</span>
                <span class="text-xs font-bold text-slate-100">Slow and high contrast</span>
                <span class="text-[10px] text-slate-400">Optional banner</span>
              </div>
            </div>

            <div
              class="lg:col-span-5 bg-slate-900/80 p-2.5 rounded-lg border border-slate-800 flex items-center justify-between gap-3"
            >
              <div class="text-xs">
                <div class="font-semibold text-slate-200">Your images</div>
                <div class="text-[10px] text-slate-400">
                  Add effects and banners to your images in the Studio
                </div>
              </div>

              <button
                @click=${() => handleOpenCode(selectedAnimationId, 'PIM firmware')}
                class="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-400 text-xs font-medium rounded border border-slate-700 flex items-center gap-1 shrink-0 transition-colors"
              >
                ${icon(Send, 'w-3.5 h-3.5')} Frame firmware
              </button>
            </div>
          </div>
        </section>

        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
          <div class="flex items-center gap-2">
            <button
              @click=${() => (this.activeTab = 'suite')}
              class=${`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
                activeTab === 'suite'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200 bg-slate-900 border border-slate-800'
              }`}
            >
              ${icon(Monitor, 'w-3.5 h-3.5')} GIF Library (${Object.keys(ANIMATION_REGISTRY).length})
            </button>
            <button
              @click=${() => (this.activeTab = 'studio')}
              class=${`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
                activeTab === 'studio'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200 bg-slate-900 border border-slate-800'
              }`}
            >
              ${icon(Sliders, 'w-3.5 h-3.5')} GIF Studio
            </button>
            <button
              @click=${() => (this.activeTab = 'simulator')}
              class=${`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
                activeTab === 'simulator'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200 bg-slate-900 border border-slate-800'
              }`}
            >
              ${icon(Cpu, 'w-3.5 h-3.5')} Display Simulator
            </button>
          </div>
        </div>

        ${
          activeTab === 'suite'
            ? html`<section class="flex flex-col gap-4">
                <div class="flex items-center justify-between">
                  <div>
                    <h2 class="text-base font-semibold text-slate-100">
                      Display Test GIFs (${DISPLAY_RES} px)
                    </h2>
                    <p class="text-xs text-slate-400">
                      Try generated images with scrolling banners or use the calibration pattern to check
                      alignment, colors, and playback.
                    </p>
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  ${animations.map(
                    (item) =>
                      html`<pim-gif-card
                        .meta=${item.meta}
                        .isSelected=${selectedAnimationId === item.meta.id}
                        .onSelect=${() => (this.selectedAnimationId = item.meta.id)}
                        .onTest=${() => {
                          this.selectedAnimationId = item.meta.id;
                          this.activeTab = 'simulator';
                        }}
                        .onOpenCode=${handleOpenCode}
                      ></pim-gif-card>`
                  )}
                </div>
              </section>`
            : activeTab === 'studio'
              ? html`<section>
                  <pim-custom-studio .frameReachable=${frameReachable}></pim-custom-studio>
                </section>`
              : activeTab === 'simulator'
                ? html`<section>
                    <pim-display-simulator
                      .selectedAnimationId=${selectedAnimationId}
                      .onSelectAnimation=${(id: string) => (this.selectedAnimationId = id)}
                    ></pim-display-simulator>
                  </section>`
                : html`<section>${renderCreditsPage()}</section>`
        }

        <section class="bg-[#11141c] border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3">
            <div class="flex items-center gap-2">
              ${icon(Send, 'w-5 h-5 text-amber-500')}
              <h3 class="text-sm font-semibold text-slate-100">Send GIFs to PIM</h3>
            </div>
            <button
              @click=${() => handleOpenCode(selectedAnimationId, 'PIM firmware')}
              class="text-xs text-amber-400 hover:underline font-medium"
            >
              Firmware setup &rarr;
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-300">
            <div class="p-3.5 bg-slate-900/60 rounded-lg border border-slate-800 flex flex-col gap-1.5">
              <span class="font-semibold text-amber-400">1. Install the Studio on the microSD card</span>
              <p class="text-slate-400 leading-relaxed">
                On your computer, run <code class="text-amber-300 font-mono">npm run pack:sd:c6</code> or
                <code class="text-amber-300 font-mono">npm run pack:sd:32e</code>. Copy
                <code class="text-amber-300 font-mono">dist-sd/www</code> to the root of the microSD card.
                Open <code class="text-amber-300 font-mono">http://patys-image-o-matic.local/</code> from a
                device on the same Wi-Fi network. The frame displays its address for five seconds after
                connecting.
              </p>
            </div>

            <div class="p-3.5 bg-slate-900/60 rounded-lg border border-slate-800 flex flex-col gap-1.5">
              <span class="font-semibold text-amber-400">2. Create and send a GIF</span>
              <p class="text-slate-400 leading-relaxed">
                Generate a GIF in the Studio and choose <strong>Send to frame</strong> next to Download GIF.
                The frame saves it to <code class="text-amber-300 font-mono">/images</code> and plays it
                immediately. This button is available when the frame hosts the Studio.
              </p>
            </div>

            <div class="p-3.5 bg-slate-900/60 rounded-lg border border-slate-800 flex flex-col gap-1.5">
              <span class="font-semibold text-amber-400">3. Manage playback and files</span>
              <p class="text-slate-400 leading-relaxed">
                Open <code class="text-amber-300 font-mono">/carousel</code> to control playback or
                <code class="text-amber-300 font-mono">/upload</code> to upload files, make GIFs from images
                or video, and remove images.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer class="mt-auto border-t border-slate-800/80 bg-[#0a0c12] py-4 px-6 text-xs text-slate-400">
        <div class="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-2">
            <span class="text-slate-300 font-medium">${APP_NAME}</span>
            <span>·</span>
            <span>${DISPLAY_DESCRIPTION} · Embedded web UI</span>
          </div>
          <div class="flex items-center gap-4 text-slate-400">
            <span>${DISPLAY_RES} px · GIF89a · Up to 12 s</span>
            <button @click=${() => (this.activeTab = 'credits')} class="text-sky-400 hover:text-sky-300">
              Credits &amp; Privacy
            </button>
          </div>
        </div>
      </footer>

      <pim-hardware-helper-modal
        .isOpen=${isModalOpen}
        .onClose=${() => (this.isModalOpen = false)}
        .selectedAnimationId=${modalTargetId}
        .selectedTitle=${modalTargetTitle}
      ></pim-hardware-helper-modal>
    </div>`;
  }
}

customElements.define('pim-app', App);
