// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import 'nui.sh.litcomponents/copy-button';
import { html } from 'lit';
import { property, state } from 'lit/decorators.js';
import { PimElement } from '../ui/pim-element';
import { icon } from '../ui/icon';
import { X, Terminal, Cpu, FileCode, HelpCircle, type IconNode } from 'lucide';
import { frameToRGB565Array } from '../lib/gifGenerator';
import { DISPLAY_RES } from '../lib/target';
// Il file vero del firmware: il modal non puo mostrare una configurazione diversa da quella usata
import pioConfig from '../../PIM/platformio.ini?raw';

type Tab = 'firmware' | 'platformio' | 'rgb565';

const TABS: { id: Tab; label: string; icon: IconNode }[] = [
  { id: 'firmware', label: 'Firmware setup', icon: HelpCircle },
  { id: 'platformio', label: 'platformio.ini', icon: FileCode },
  { id: 'rgb565', label: 'RGB565 C array (PROGMEM)', icon: Terminal },
];

const code = 'text-amber-300 font-mono';
const card = 'bg-slate-900/60 p-4 rounded-lg border border-slate-800';

export class HardwareHelperModal extends PimElement {
  @property({ attribute: false }) isOpen!: boolean;
  @property({ attribute: false }) onClose!: () => void;
  @property({ attribute: false }) selectedAnimationId!: string;
  @property({ attribute: false }) selectedTitle!: string;
  @state() private activeTab: Tab = 'firmware';

  protected render() {
    const { isOpen, onClose, selectedAnimationId, selectedTitle, activeTab } = this;

    if (!isOpen) return null;

    const rgb565Code = activeTab === 'rgb565' ? frameToRGB565Array(selectedAnimationId, 0).cCode : '';

    return html`<div
      class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in"
    >
      <div
        class="relative w-full max-w-4xl bg-[#11141c] border border-slate-700 rounded-xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
      >
        <div class="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div class="flex items-center gap-2.5">
            <div
              class="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center"
            >
              ${icon(Cpu, 'w-5 h-5')}
            </div>
            <div>
              <h3 class="text-sm font-semibold text-slate-100">PIM firmware</h3>
              <p class="text-xs text-slate-400">
                Current test: <span class="text-amber-400 font-medium">${selectedTitle}</span>
              </p>
            </div>
          </div>
          <button
            @click=${onClose}
            aria-label="Close"
            class="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg transition-colors"
          >
            ${icon(X, 'w-5 h-5')}
          </button>
        </div>

        <div class="flex border-b border-slate-800 bg-slate-900/60 px-5 gap-4 overflow-x-auto">
          ${TABS.map(
            (tab) =>
              html`<button
                @click=${() => (this.activeTab = tab.id)}
                class=${`py-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'border-amber-500 text-amber-400'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                ${icon(tab.icon, 'w-3.5 h-3.5')} ${tab.label}
              </button>`
          )}
        </div>

        <div class="p-5 flex-1 overflow-y-auto">
          ${
            activeTab === 'firmware' &&
            html`<div class="flex flex-col gap-4 text-xs text-slate-300">
              <div class=${card}>
                <h4 class="font-semibold text-amber-400 mb-2">Build the firmware</h4>
                <p>
                  Open <code class=${code}>PIM/PIM.ino</code> in Arduino IDE with the Arduino-ESP32 3.x core.
                  Copy <code class=${code}>secrets.example.h</code> to
                  <code class=${code}>secrets.h</code> and enter your Wi-Fi settings to enable the web
                  interface.
                </p>
              </div>

              <div class="overflow-x-auto">
                <table class="w-full text-left border border-slate-800 rounded-lg overflow-hidden">
                  <thead class="bg-slate-900/80 text-slate-400">
                    <tr>
                      <th class="p-2.5 font-medium">Board</th>
                      <th class="p-2.5 font-medium">Arduino IDE settings</th>
                      <th class="p-2.5 font-medium">Display</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-800">
                    <tr>
                      <td class="p-2.5">Waveshare ESP32-C6-LCD-1.3</td>
                      <td class="p-2.5">ESP32C6 Dev Module, USB CDC On Boot enabled, Huge APP</td>
                      <td class="p-2.5">ST7789 240×240</td>
                    </tr>
                    <tr>
                      <td class="p-2.5">ESP32-32E with 4-inch display</td>
                      <td class="p-2.5">ESP32 Dev Module, Huge APP, 4 MB flash</td>
                      <td class="p-2.5">ST7796S 320×480</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div class=${card}>
                <h4 class="font-semibold text-amber-400 mb-2">Install the Studio on the microSD card</h4>
                <p>
                  Run <code class=${code}>npm run pack:sd -- c6</code> or${' '}
                  <code class=${code}>npm run pack:sd -- 32e</code>. Copy${' '}
                  <code class=${code}>dist-sd/www</code> to the root of the microSD card, then open${' '}
                  <code class=${code}>http://patys-image-o-matic.local/</code> from the same Wi-Fi network.
                  Use${' '} <code class=${code}>/upload</code> to manage files and
                  <code class=${code}>/carousel</code> to control playback.
                </p>
              </div>
            </div>`
          }
          ${
            activeTab === 'platformio' &&
            html`<div class="flex flex-col gap-3">
              <div class="flex items-center justify-between gap-3">
                <span class="text-xs text-slate-400">
                  The repository’s <code class=${code}>PIM/platformio.ini</code> includes an environment for
                  each board.
                </span>
                <nlc-copy-button label="Copy configuration" .value=${pioConfig}></nlc-copy-button>
              </div>
              <pre
                class="p-3.5 bg-slate-950 rounded-lg text-xs font-mono text-amber-200 border border-slate-800 overflow-x-auto leading-relaxed"
              >
                  ${pioConfig}
                </pre>
            </div>`
          }
          ${
            activeTab === 'rgb565' &&
            html`<div class="flex flex-col gap-3">
              <div class="flex items-center justify-between gap-3">
                <span class="text-xs text-slate-400">
                  A single frame in 16-bit RGB565 (${DISPLAY_RES} pixels), ready to draw with${' '}
                  <code class="text-amber-400 font-mono">gfx-&gt;draw16bitRGBBitmap()</code>.
                </span>
                <nlc-copy-button label="Copy C array" .value=${rgb565Code}></nlc-copy-button>
              </div>
              <pre
                class="p-3.5 bg-slate-950 rounded-lg text-xs font-mono text-slate-300 border border-slate-800 overflow-x-auto max-h-[380px] leading-relaxed"
              >
                  ${rgb565Code}
                </pre>
            </div>`
          }
        </div>
      </div>
    </div>`;
  }
}

customElements.define('pim-hardware-helper-modal', HardwareHelperModal);
