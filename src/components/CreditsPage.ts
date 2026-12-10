// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import { html } from 'lit';
import { icon } from '../ui/icon';
import { ExternalLink, ShieldCheck, Heart } from 'lucide';
import { CREDIT_SECTIONS, PRIVACY_POINTS } from '../lib/credits';

export function renderCreditsPage() {
  return html`<div class="bg-[#11141c] border border-slate-800 rounded-xl p-5 shadow-xl flex flex-col gap-6">
    <div class="border-b border-slate-800 pb-4">
      <h2 class="text-base font-semibold text-slate-100 flex items-center gap-2">
        ${icon(Heart, 'w-5 h-5 text-amber-500')} Credits, Licenses &amp; Privacy
      </h2>
      <p class="text-xs text-slate-400 mt-1">
        Paty&apos;s Image-o-Matic is MIT-licensed software by${' '}
        <a href="https://github.com/Strae" class="text-sky-400 hover:text-sky-300">Strae</a>. The source
        distribution includes the dependency audit in <code>CREDITS.md</code>.
        ${
          !import.meta.env.DEV &&
          html` Read the
            <a href="./THIRD-PARTY-NOTICES.txt" class="text-sky-400 hover:text-sky-300">bundled notices</a>.`
        }
      </p>
    </div>

    <section class="flex flex-col gap-3">
      <h3 class="text-sm font-semibold text-slate-100 flex items-center gap-2">
        ${icon(ShieldCheck, 'w-4 h-4 text-emerald-400')} Privacy
      </h3>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        ${PRIVACY_POINTS.map(
          (point) =>
            html`<div class="p-3 bg-slate-900/60 rounded-lg border border-slate-800">
              <div class="text-xs font-semibold text-emerald-300 mb-1">${point.title}</div>
              <p class="text-[11px] text-slate-400 leading-relaxed">${point.text}</p>
            </div>`
        )}
      </div>
    </section>

    ${CREDIT_SECTIONS.map(
      (section) =>
        html`<section class="flex flex-col gap-2">
          <h3 class="text-sm font-semibold text-slate-100">${section.title}</h3>
          <div class="overflow-x-auto rounded-lg border border-slate-800">
            <table class="w-full text-[11px] text-left">
              <thead class="bg-slate-900/80 text-slate-300">
                <tr>
                  <th class="px-3 py-2 font-semibold">Name</th>
                  <th class="px-3 py-2 font-semibold">License</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800/80">
                ${section.items.map(
                  (item) =>
                    html`<tr class="align-top">
                      <td class="px-3 py-2 whitespace-nowrap">
                        <a
                          href=${item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          class="text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"
                        >
                          ${item.name} ${icon(ExternalLink, 'w-3 h-3')}
                        </a>
                      </td>
                      <td class="px-3 py-2 text-slate-300">${item.license}</td>
                    </tr>`
                )}
              </tbody>
            </table>
          </div>
        </section>`
    )}
  </div>`;
}
