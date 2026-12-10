// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

// Build the Studio for a display profile and package it for the PIM microSD card.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { TARGET_FORMAT, resolveTarget } from './lib/target.mjs';

const root = path.resolve(import.meta.dirname, '..');

const args = process.argv.slice(2);
// --out DIR: package into DIR/www (build in DIR/build) instead of dist-sd/
const outIndex = args.indexOf('--out');
const outDir = outIndex >= 0 ? args[outIndex + 1] : 'dist-sd';
if (outIndex >= 0) {
  if (!outDir || outDir.startsWith('--')) fail('--out needs a directory.');
  args.splice(outIndex, 2);
}
const buildDir = path.resolve(root, outDir, 'build');
const target = path.resolve(root, outDir, 'www');
const flags = new Set(args.filter((arg) => arg.startsWith('--')));
const positional = args.filter((arg) => !arg.startsWith('--'));
const skipImages = flags.has('--skip-images');
const overwrite = flags.has('--overwrite');
for (const flag of flags) {
  if (flag !== '--skip-images' && flag !== '--overwrite') fail(`Unknown option: ${flag}`);
}
if (positional.length > 1) {
  fail(
    `Expected one display target. Use ${TARGET_FORMAT}.`,
  );
}

function fail(message) {
  console.error(`\nError: ${message}`);
  process.exit(1);
}

let board;
try {
  board = resolveTarget(root, positional[0]);
} catch (error) {
  fail(error.message);
}
const targetText = `${board.width}x${board.height}|${board.description}`;
console.log(`Display: ${board.description} (${board.width}x${board.height})`);

if (fs.existsSync(target) && !overwrite) {
  fail(
    `${path.relative(root, target)} already exists. Move it aside and run the command again, ` +
      'or use --overwrite to replace the package.',
  );
}

// Build for the selected display.
const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const build = spawnSync(process.execPath, [vite, 'build', '--outDir', path.relative(root, buildDir)], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DISPLAY_TARGET: targetText, ...(skipImages && { INCLUDE_LOCAL_IMAGES: '0' }) },
});
if (build.status !== 0) fail('The Studio build failed.');

// Copy into dist-sd/www, gzipping text.
if (overwrite) fs.rmSync(target, { recursive: true, force: true });
const COMPRESSIBLE = /\.(html|js|mjs|css|json|svg|txt)$/i;
const IMAGE = /\.(png|jpe?g|gif)$/i;
let files = 0;
let images = 0;
let bytesIn = 0;
let bytesOut = 0;

function visit(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const from = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      visit(from);
      continue;
    }
    const isImage = IMAGE.test(entry.name);
    if (skipImages && isImage) continue;
    const relative = path.relative(buildDir, from);
    const data = fs.readFileSync(from);
    const compress = COMPRESSIBLE.test(entry.name);
    const out = path.join(target, relative + (compress ? '.gz' : ''));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const payload = compress ? zlib.gzipSync(data, { level: 9 }) : data;
    fs.writeFileSync(out, payload);
    files += 1;
    if (isImage) images += 1;
    bytesIn += data.length;
    bytesOut += payload.length;
  }
}

visit(buildDir);

const mb = (n) => (n / 1024 / 1024).toFixed(1);
console.log(
  `\n${files} files in ${path.relative(root, target)} (${mb(bytesIn)} MB -> ${mb(bytesOut)} MB), ` +
    `including ${images} local images at ${board.width}x${board.height}.`,
);
console.log('Copy the "www" folder to the root of the microSD card, then reinsert the card.');
