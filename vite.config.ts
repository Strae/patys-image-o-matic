// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

import tailwindcss from '@tailwindcss/vite';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {resizeAll} from './scripts/lib/resize.mjs';
import {licenseNotices} from './scripts/lib/license-notices.mjs';
import {resolveTarget} from './scripts/lib/target.mjs';

const ROOT = import.meta.dirname;
const TARGET = resolveTarget(ROOT);
const RESOURCES_DIR = path.resolve(ROOT, 'resources');
const CACHE_DIR = path.resolve(ROOT, '.display-cache');
const SAMPLES_MODULE = 'virtual:sample-images';
const RESOLVED_SAMPLES_MODULE = `\0${SAMPLES_MODULE}`;
const IMAGE_FILE = /\.(png|jpe?g|gif)$/i;

// Solo file PNG/JPEG/GIF veri (scarta file vuoti, download interrotti, ecc.)
function isImageFile(file: string): boolean {
  const header = Buffer.alloc(4);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, header, 0, 4, 0);
  } finally {
    fs.closeSync(fd);
  }
  const isPng = header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47;
  const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isGif = header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x38;
  return isPng || isJpeg || isGif;
}

interface ScannedCollection {
  id: string;
  images: string[];
}

function scanResources(): ScannedCollection[] {
  const collections: ScannedCollection[] = [];
  const visit = (dir: string) => {
    const entries = fs.readdirSync(dir, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name));
    const id = path.relative(RESOURCES_DIR, dir).split(path.sep).join('/');
    const collection: ScannedCollection = {id, images: []};
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const relative = path.relative(RESOURCES_DIR, full).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && relative !== 'generated-samples') visit(full);
      } else if (entry.isFile() && IMAGE_FILE.test(entry.name) && isImageFile(full)) {
        collection.images.push(relative);
      }
    }
    if (id && collection.images.length) collections.push(collection);
  };
  if (fs.existsSync(RESOURCES_DIR)) visit(RESOURCES_DIR);
  return collections.sort((a, b) => a.id.localeCompare(b.id));
}

// Salvataggio dallo strumento di ritaglio (solo `npm run dev`): scrive un PNG/JPEG in
// resources/<cartella>/. Accetta solo richieste dal computer stesso: il server di sviluppo
// e' raggiungibile dalla rete locale (--host=0.0.0.0).
const MAX_SAVE_BYTES = 3 * 1024 * 1024;
// File e cartelle appena scritti dallo strumento di ritaglio: aggiornano la galleria
// senza ricaricare la pagina (si perderebbe lo stato dello Studio)
const savedByTool = new Set<string>();
const SAFE_FOLDER = /^[a-zA-Z0-9][a-zA-Z0-9 _.-]*(\/[a-zA-Z0-9][a-zA-Z0-9 _.-]*)*$/;
const SAFE_FILE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*\.(png|jpe?g)$/i;

function saveResourceFile(folder: string, fileName: string, base64: string): string {
  if (!SAFE_FOLDER.test(folder) || folder.split('/').some((part) => part === '..' || part === '.')) {
    throw new Error('Invalid folder name. Use letters, numbers, spaces, hyphens, underscores, or periods');
  }
  if (folder.split('/')[0] === 'generated-samples') throw new Error('That folder name is reserved for generated samples');
  if (!SAFE_FILE.test(fileName)) throw new Error('Invalid file name');
  const data = Buffer.from(base64, 'base64');
  if (data.length === 0 || data.length > MAX_SAVE_BYTES) throw new Error('The image is empty or too large');
  const isPng = data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
  const isJpeg = data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (!(isPng && /\.png$/i.test(fileName)) && !(isJpeg && /\.jpe?g$/i.test(fileName))) {
    throw new Error('The content does not match the PNG or JPEG format');
  }
  const dir = path.resolve(RESOURCES_DIR, folder);
  if (!dir.startsWith(RESOURCES_DIR + path.sep)) throw new Error('Invalid destination path');
  for (let current = dir; current !== RESOURCES_DIR; current = path.dirname(current)) {
    if (!fs.existsSync(current)) savedByTool.add(current);
  }
  fs.mkdirSync(dir, {recursive: true});
  // Non sovrascrive: foto.jpg -> foto-2.jpg, foto-3.jpg, ...
  const extension = path.extname(fileName);
  const stem = fileName.slice(0, -extension.length);
  let target = path.join(dir, fileName);
  for (let n = 2; fs.existsSync(target); n++) target = path.join(dir, `${stem}-${n}${extension}`);
  savedByTool.add(target);
  fs.writeFileSync(target, data, {flag: 'wx'});
  return path.relative(path.dirname(RESOURCES_DIR), target).split(path.sep).join('/');
}

function sampleImagesPlugin(): Plugin {
  let isBuild = false;
  return {
    name: 'sample-images',
    configResolved(config) {
      isBuild = config.command === 'build';
    },
    resolveId(id) {
      if (id === SAMPLES_MODULE) return RESOLVED_SAMPLES_MODULE;
    },
    async load(id) {
      if (id !== RESOLVED_SAMPLES_MODULE) return;
      const collections = !isBuild || process.env.INCLUDE_LOCAL_IMAGES === '1' ? scanResources() : [];

      // Copie ridimensionate alla scheda (in build un errore ferma tutto: niente immagini enormi
      // che finiscono per sbaglio sulla microSD; in sviluppo si ripiega sull'originale)
      const sources = collections.flatMap((c) => c.images.map((relative) => path.join(RESOURCES_DIR, relative)));
      const resized = await resizeAll(sources, CACHE_DIR, TARGET.width, TARGET.height, (source, error) => {
        const message = `${path.relative(ROOT, source)}: ${error.message}`;
        if (isBuild) this.error(`Could not resize ${message}`);
        else this.warn(`Could not resize ${message} (using the original)`);
      });
      if (sources.length) {
        const values = [...resized.values()];
        const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
        const before = values.reduce((sum, r) => sum + r.bytesIn, 0);
        const after = values.reduce((sum, r) => sum + r.bytesOut, 0);
        this.info(
          `${values.length} images at ${TARGET.width}x${TARGET.height} (${mb(before)} MB -> ${mb(after)} MB, ` +
            `${values.filter((r) => r.cached).length} from cache)`,
        );
      }

      if (isBuild && collections.length) {
        this.info(`Including local image collections: ${collections.map((c) => c.id).join(', ')}`);
      }
      const imports: string[] = [];
      const importUrl = (rootRelative: string) => {
        imports.push(`import file${imports.length} from ${JSON.stringify(`${rootRelative}?url`)};`);
        return `file${imports.length - 1}`;
      };
      const imageUrl = (relative: string) => {
        const copy = resized.get(path.join(RESOURCES_DIR, relative));
        return importUrl(copy ? `/${path.relative(ROOT, copy.file).split(path.sep).join('/')}` : `/resources/${relative}`);
      };
      const items = collections.map((c) => {
        const images = c.images.map((relative) => `${JSON.stringify(path.posix.basename(relative))}: ${imageUrl(relative)}`);
        return `  {id: ${JSON.stringify(c.id)}, images: {${images.join(', ')}}},`;
      });
      return [...imports, `export const collections = [\n${items.join('\n')}\n];`].join('\n');
    },
    configureServer(server) {
      // Aggiungendo, togliendo o scaricando immagini basta ricaricare la pagina
      server.watcher.add(RESOURCES_DIR);
      const onChange = (file: string) => {
        if (!file.startsWith(RESOURCES_DIR)) return;
        const module = server.moduleGraph.getModuleById(RESOLVED_SAMPLES_MODULE);
        if (module) server.moduleGraph.invalidateModule(module);
        if (savedByTool.delete(file)) return;
        server.ws.send({type: 'full-reload'});
      };
      for (const event of ['add', 'unlink', 'change', 'addDir', 'unlinkDir'] as const) {
        server.watcher.on(event, onChange);
      }

      server.middlewares.use('/__resources/save', (req, res) => {
        const reply = (status: number, body: object) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        const remote = req.socket.remoteAddress ?? '';
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) {
          return reply(403, {error: 'Saving is only available from the computer running npm run dev'});
        }
        if (req.method !== 'POST') return reply(405, {error: 'Use POST'});
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_SAVE_BYTES * 1.4) req.destroy();
          else chunks.push(chunk);
        });
        req.on('end', () => {
          try {
            const {folder, fileName, data} = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (typeof folder !== 'string' || typeof fileName !== 'string' || typeof data !== 'string') {
              throw new Error('Invalid request');
            }
            reply(200, {path: saveResourceFile(folder.trim(), fileName, data)});
          } catch (error) {
            reply(400, {error: error instanceof Error ? error.message : 'Invalid request'});
          }
        });
      });
    },
  };
}

// Titolo e descrizione della pagina con la risoluzione e la scheda scelte (segnaposto in index.html)
function displayTitlePlugin(): Plugin {
  return {
    name: 'display-title',
    transformIndexHtml(html) {
      return html
        .replaceAll('%DISPLAY_RES%', `${TARGET.width}×${TARGET.height}`)
        .replaceAll('%DISPLAY_DESCRIPTION%', TARGET.description.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'));
    },
  };
}

export default defineConfig(() => {
  return {
    base: './',
    plugins: [tailwindcss(), sampleImagesPlugin(), displayTitlePlugin(), licenseNotices(ROOT)],
    // Costanti lette da src/lib/target.ts
    define: {
      __DISPLAY_W__: String(TARGET.width),
      __DISPLAY_H__: String(TARGET.height),
      __DISPLAY_DESCRIPTION__: JSON.stringify(TARGET.description),
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      watch: {ignored: ['**/.display-cache/**']},
    },
  };
});
