// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// Include browser dependencies and their transitive notices. Vite and Rolldown also
// emit small runtime helpers. Other build tools are used only on the developer's machine.
export function licenseNotices(root) {
  return {
    name: 'license-notices',
    apply: 'build',
    generateBundle() {
      const manifestPath = path.join(root, 'package.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const fonts = Object.keys(manifest.dependencies).filter((name) => name.startsWith('@fontsource/'));
      const notices = new Map();

      function collect(name, importer, transitive = true) {
        const require = createRequire(importer);
        const dir = require.resolve.paths(name + "/")
          ?.map((base) => path.join(base, name))
          .find((base) => fs.existsSync(path.join(base, 'package.json')));
        if (!dir) throw new Error(`Could not locate licensing information for ${name}.`);
        const pkgPath = path.join(dir, 'package.json');
        if (notices.has(pkgPath)) return;

        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        const files = fs.readdirSync(dir, { withFileTypes: true })
          .filter((entry) => entry.isFile() && /^(licen[cs]es?|notice|copying)(\.|$)/i.test(entry.name))
          .map((entry) => entry.name);
        const license = name === 'jszip' ? 'MIT (selected from the upstream dual license)' : pkg.license;
        const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8');
        const text = files.sort().map((file) => read(file).trim());
        if (name === '@fontsource/fira-mono') {
          // The npm package omits the original notice from Google Fonts' ofl/firamono/OFL.txt.
          text.unshift('Copyright (c) 2012-2013, The Mozilla Corporation and Telefonica S.A.');
        }
        if (name === 'isarray' && text.length === 0) text.push(read('README.md').split('## License').at(-1).trim());
        if (name === 'pako') {
          const zlibNotice = read('lib/zlib/deflate.js').match(/\/\/ \(C\)[\s\S]*?(?=\n\nvar)/);
          if (!zlibNotice) throw new Error('Could not locate the bundled zlib notice in pako.');
          text.push(zlibNotice[0]);
        }
        if (!text.length) throw new Error(`No license notice in ${name}@${pkg.version}.`);
        notices.set(pkgPath, [`${name}@${pkg.version} — ${license}`, ...text].join('\n\n'));
        if (transitive) {
          for (const dep of Object.keys(pkg.dependencies ?? {})) {
            // Lit's browser entry points never load its server-side DOM shim.
            if (dep !== '@lit-labs/ssr-dom-shim') collect(dep, pkgPath);
          }
        }
      }

      for (const name of ['lit', 'lucide', 'gifenc', 'jszip', 'tailwindcss', ...fonts]) {
        collect(name, manifestPath);
      }
      // PIM imports only the component entry points whose browser dependencies are Lit.
      collect('nui.sh.litcomponents', manifestPath, false);
      collect('vite', manifestPath, false);
      collect('rolldown', path.join(root, 'node_modules/vite/package.json'), false);
      this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: fs.readFileSync(path.join(root, 'LICENSE')) });
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: [...notices.values()].join('\n\n---\n\n') + '\n' });
    },
  };
}
