// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

#pragma once

#include <pgmspace.h>

// Pagina web servita dalla ESP32 (GET /). Tutto il lavoro pesante (ridimensionamento,
// creazione GIF) avviene nel browser; la ESP32 riceve solo il file finito.
// Il blocco <script> e autonomo: nessuna libreria esterna, funziona senza internet.
static const char WEB_UI_HTML[] PROGMEM = R"rawliteral(<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PIM</title>
<style>
:root{--bg:#f4f4f1;--card:#fff;--ink:#1c1c1a;--mute:#6b6b66;--line:#dcdcd5;--acc:#c2410c;--accink:#fff;--ok:#15803d;--err:#b91c1c}
@media(prefers-color-scheme:dark){:root{--bg:#161614;--card:#21211e;--ink:#ecece6;--mute:#9a9a92;--line:#37372f;--acc:#fb923c;--accink:#1c1209;--ok:#4ade80;--err:#f87171}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,sans-serif}
main{max-width:560px;margin:0 auto;padding:16px}
h1{font-size:1.3rem;margin:4px 0 16px}
h2{font-size:1rem;margin:0 0 12px}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:16px}
button,.btn{font:inherit;min-height:44px;padding:0 16px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer}
button.primary{background:var(--acc);color:var(--accink);border-color:var(--acc);font-weight:600}
button:disabled{opacity:.45;cursor:default}
button.danger{color:var(--err)}
label{display:block;margin:12px 0 4px;font-size:.9rem;color:var(--mute)}
select,input[type=text]{font:inherit;width:100%;min-height:44px;padding:0 10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}
input[type=range]{width:100%;accent-color:var(--acc)}
input[type=file]{width:100%}
.modes{display:flex;gap:8px;margin:12px 0}
.modes label{flex:1;margin:0;text-align:center;border:1px solid var(--line);border-radius:8px;padding:10px;color:var(--ink);cursor:pointer}
.modes input{position:absolute;opacity:0}
.modes label:has(input:checked){background:var(--acc);color:var(--accink);border-color:var(--acc);font-weight:600}
.modes label:has(input:focus-visible){outline:2px solid var(--ink);outline-offset:2px}
.row{display:flex;gap:8px;align-items:center}
.row>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hint{color:var(--mute);font-size:.85rem;margin:6px 0 0}
.opt{display:flex;gap:8px;align-items:center;margin:12px 0 0;font-size:.95rem}
#preview{display:block;width:auto;height:auto;max-width:100%;max-height:360px;margin:12px auto;border-radius:8px;background:#000;image-rendering:auto}
progress{width:100%;height:10px;margin-top:12px;accent-color:var(--acc)}
#status{min-height:1.4em;margin:12px 0 0;font-size:.95rem}
#status[data-kind=ok]{color:var(--ok)}
#status[data-kind=err]{color:var(--err)}
ul{list-style:none;margin:0;padding:0}
li{display:flex;gap:8px;align-items:center;padding:8px 0;border-top:1px solid var(--line)}
li:first-child{border-top:0}
li.now>span::before{content:"\25B6  ";color:var(--acc)}
li button{min-width:44px;padding:0 10px}
li input[type=checkbox]{width:24px;height:24px;flex:none;accent-color:var(--acc)}
.nav{display:flex;gap:8px;margin-bottom:8px}
.nav button{flex:1}
[hidden]{display:none!important}
</style>
</head>
<body>
<main>
<h1>PIM</h1>
<p id="studioMissing" class="hint" hidden style="margin:-8px 0 16px;color:var(--err)">To install the Studio, run <code>npm run pack:sd</code> for your display and copy <b>www</b> to the root of the microSD card.</p>
<script>if (location.search.indexOf("studio=missing") >= 0) document.getElementById("studioMissing").hidden = false;</script>

<section aria-labelledby="h-new">
  <h2 id="h-new">New image</h2>
  <input id="file" type="file" accept="image/*,video/*" multiple aria-label="Choose images or a video">
  <p class="hint" id="picked">Choose JPG, PNG, GIF, or a short video.</p>

  <div class="modes" role="radiogroup" aria-label="Mode">
    <label><input type="radio" name="mode" value="send" checked>Send as is</label>
    <label><input type="radio" name="mode" value="gif">Create GIF</label>
  </div>

  <div id="optSend">
    <div class="opt"><input id="optimize" type="checkbox" checked><label id="optimizeLabel" for="optimize" style="margin:0;color:inherit">Resize JPG/PNG to fit the display</label></div>
    <p class="hint">GIFs are sent as is.</p>
  </div>

  <div id="optGif" hidden>
    <div id="optFrames">
      <label for="delay">Time per image: <b id="delayOut">300</b> ms</label>
      <input id="delay" type="range" min="50" max="2000" step="50" value="300">
      <p class="hint">Frames follow filename order.</p>
    </div>
    <div id="optVideo" hidden>
      <label for="fps">Frames per second: <b id="fpsOut">8</b></label>
      <input id="fps" type="range" min="2" max="15" step="1" value="8">
      <label for="maxsec">Maximum duration: <b id="maxsecOut">4</b> s</label>
      <input id="maxsec" type="range" min="1" max="8" step="1" value="4">
    </div>
  </div>

  <label for="fit">Image fit</label>
  <select id="fit">
    <option value="cover">Fill (crop edges)</option>
    <option value="contain">Fit (black bars)</option>
  </select>

  <label for="name">File name</label>
  <input id="name" type="text" maxlength="60" autocomplete="off" placeholder="automatic">

  <img id="preview" alt="GIF preview" hidden>
  <p class="hint" id="gifInfo" hidden></p>

  <div class="row" style="margin-top:12px">
    <button id="make" hidden>Create GIF</button>
    <button id="send" class="primary" style="flex:1" disabled>Send to frame</button>
  </div>
  <progress id="bar" max="1" value="0" hidden aria-label="Progress"></progress>
  <p id="status" role="status" aria-live="polite"></p>
</section>

<section aria-labelledby="h-list">
  <h2 id="h-list">On the frame</h2>
  <div class="nav">
    <button id="prev" aria-label="Previous image">&#9664; Prev</button>
    <button id="next" aria-label="Next image">Next &#9654;</button>
    <button id="refresh" aria-label="Refresh list">&#8635;</button>
  </div>
  <ul id="list"></ul>
  <p class="hint" id="listMsg"></p>
  <button id="delSel" class="danger" style="width:100%;margin-top:8px" disabled>Delete selected</button>
</section>
</main>

<script>
"use strict";
const TRANS = 255, MAX_FRAMES = 80;
let W = 0, H = 0;
const $ = id => document.getElementById(id);
const state = { files: [], gif: null, busy: false };

/* ---------- GIF encoder (palette median-cut + frame differenziali) ---------- */
function buildPalette(frames, maxColors) {
  const hist = new Uint32Array(32768);
  for (const d of frames)
    for (let i = 0; i < d.length; i += 4)
      hist[((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)]++;
  const all = [];
  for (let c = 0; c < 32768; c++) if (hist[c]) all.push(c);
  const chan = (c, k) => (c >> (10 - 5 * k)) & 31;
  const weight = b => { let s = 0; for (const c of b) s += hist[c]; return s; };
  const boxes = [all];
  while (boxes.length < maxColors) {
    let bi = -1, bw = -1;
    boxes.forEach((b, i) => { if (b.length > 1) { const w = weight(b); if (w > bw) { bw = w; bi = i; } } });
    if (bi < 0) break;
    const b = boxes[bi];
    let axis = 0, widest = -1;
    for (let k = 0; k < 3; k++) {
      let lo = 31, hi = 0;
      for (const c of b) { const v = chan(c, k); if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo > widest) { widest = hi - lo; axis = k; }
    }
    b.sort((x, y) => chan(x, axis) - chan(y, axis));
    let acc = 0, cut = 0;
    for (; cut < b.length - 1; cut++) { acc += hist[b[cut]]; if (acc >= bw / 2) break; }
    if (cut >= b.length - 1) cut = b.length - 2;
    boxes[bi] = b.slice(0, cut + 1);
    boxes.push(b.slice(cut + 1));
  }
  const pal = new Uint8Array(256 * 3);
  boxes.forEach((b, i) => {
    let w = 0, r = 0, g = 0, bl = 0;
    for (const c of b) { const n = hist[c]; w += n; r += chan(c, 0) * n; g += chan(c, 1) * n; bl += chan(c, 2) * n; }
    const ex = m => { const v = Math.round(m / w); return (v << 3) | (v >> 2); };
    pal[i * 3] = ex(r); pal[i * 3 + 1] = ex(g); pal[i * 3 + 2] = ex(bl);
  });
  return { pal, count: boxes.length };
}

function indexFrame(d, pal, count, cache) {
  const out = new Uint8Array(W * H);
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    let v = cache[key];
    if (v < 0) {
      let best = 1e9;
      for (let j = 0; j < count; j++) {
        const dr = d[i] - pal[j * 3], dg = d[i + 1] - pal[j * 3 + 1], db = d[i + 2] - pal[j * 3 + 2];
        const dist = dr * dr + dg * dg + db * db;
        if (dist < best) { best = dist; v = j; }
      }
      cache[key] = v;
    }
    out[p] = v;
  }
  return out;
}

function lzw(data, minCode) {
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1;
  const dict = new Map();
  const out = [];
  let cur = 0, bits = 0;
  const emit = c => { cur |= c << bits; bits += size; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
  emit(clear);
  let prefix = data[0];
  for (let i = 1; i < data.length; i++) {
    const k = data[i], key = (prefix << 8) | k, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next === 4096) { emit(clear); dict.clear(); next = eoi + 1; size = minCode + 1; }
    else { if (next >= (1 << size)) size++; dict.set(key, next++); }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(cur & 255);
  return out;
}

// frames: array di RGBA 240x240; delayCs: centesimi di secondo per fotogramma
function encodeGif(frames, delayCs, onProgress) {
  const { pal, count } = buildPalette(frames, 255);
  const cache = new Int16Array(32768).fill(-1);
  const bytes = [];
  const w16 = v => bytes.push(v & 255, (v >> 8) & 255);
  for (const ch of "GIF89a") bytes.push(ch.charCodeAt(0));
  w16(W); w16(H); bytes.push(0xF7, 0, 0);
  for (let i = 0; i < 768; i++) bytes.push(pal[i]);
  bytes.push(0x21, 0xFF, 0x0B);
  for (const ch of "NETSCAPE2.0") bytes.push(ch.charCodeAt(0));
  bytes.push(3, 1, 0, 0, 0);

  let prev = null;
  frames.forEach((rgba, f) => {
    const idx = indexFrame(rgba, pal, count, cache);
    let x0 = 0, y0 = 0, w = W, h = H, data = idx;
    if (prev) {
      let minX = W, minY = H, maxX = -1, maxY = -1;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if (idx[y * W + x] !== prev[y * W + x]) {
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
      if (maxX < 0) { w = 1; h = 1; data = Uint8Array.of(TRANS); }
      else {
        x0 = minX; y0 = minY; w = maxX - minX + 1; h = maxY - minY + 1;
        data = new Uint8Array(w * h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const a = idx[(y0 + y) * W + x0 + x];
            data[y * w + x] = a === prev[(y0 + y) * W + x0 + x] ? TRANS : a;
          }
      }
    }
    bytes.push(0x21, 0xF9, 4, (1 << 2) | (prev ? 1 : 0)); w16(delayCs); bytes.push(TRANS, 0);
    bytes.push(0x2C); w16(x0); w16(y0); w16(w); w16(h); bytes.push(0, 8);
    const packed = lzw(data, 8);
    for (let i = 0; i < packed.length; i += 255) {
      const n = Math.min(255, packed.length - i);
      bytes.push(n);
      for (let j = 0; j < n; j++) bytes.push(packed[i + j]);
    }
    bytes.push(0);
    prev = idx;
    if (onProgress) onProgress((f + 1) / frames.length);
  });
  bytes.push(0x3B);
  return new Uint8Array(bytes);
}

/* ---------- Acquisizione frames ---------- */
const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
ctx.imageSmoothingQuality = "high";

function drawFit(src, sw, sh, mode) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const k = (mode === "cover" ? Math.max : Math.min)(W / sw, H / sh);
  const dw = sw * k, dh = sh * k;
  ctx.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

async function imageFrame(file, mode) {
  const bmp = await createImageBitmap(file);
  drawFit(bmp, bmp.width, bmp.height, mode);
  bmp.close();
  return ctx.getImageData(0, 0, W, H).data;
}

async function videoFrames(file, fps, maxSec, mode, onProgress) {
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto";
  const url = URL.createObjectURL(file);
  try {
    v.src = url;
    await new Promise((ok, ko) => { v.onloadeddata = ok; v.onerror = () => ko(new Error("Could not read video.")); });
    const dur = Math.min(v.duration || maxSec, maxSec);
    const n = Math.max(1, Math.min(MAX_FRAMES, Math.floor(dur * fps)));
    const out = [];
    for (let i = 0; i < n; i++) {
      await new Promise(ok => { v.onseeked = ok; v.currentTime = i / fps + 0.001; });
      drawFit(v, v.videoWidth, v.videoHeight, mode);
      out.push(ctx.getImageData(0, 0, W, H).data);
      onProgress((i + 1) / n);
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------- UI ---------- */
const isVideo = f => f.type.startsWith("video/");
const isGifFile = f => f.type === "image/gif";
const mode = () => document.querySelector("input[name=mode]:checked").value;

function setStatus(msg, kind) { $("status").textContent = msg; $("status").dataset.kind = kind || ""; }
function setProgress(v) { $("bar").hidden = v == null; if (v != null) $("bar").value = v; }
function setBusy(b) {
  state.busy = b;
  for (const id of ["make", "send", "file", "prev", "next", "refresh"]) $(id).disabled = b;
  if (!b) updateMode();
  updateDelete();
}

function canSend() { return W > 0 && (mode() === "gif" ? !!state.gif : state.files.length > 0); }

function updateMode() {
  const gif = mode() === "gif";
  const video = state.files.some(isVideo);
  $("optSend").hidden = gif;
  $("optGif").hidden = !gif;
  $("optVideo").hidden = !video;
  $("optFrames").hidden = video;
  $("make").hidden = !gif;
  $("make").disabled = state.busy || !W;
  $("send").textContent = gif ? "Send GIF" : "Send to frame";
  $("send").disabled = state.busy || !canSend();
  $("name").disabled = !gif && state.files.length > 1;
  const showPreview = gif && !!state.gif;
  $("preview").hidden = !showPreview;
  $("gifInfo").hidden = !showPreview;
}

function resetGif() {
  if (state.gif) URL.revokeObjectURL(state.gif.url);
  state.gif = null;
  $("preview").removeAttribute("src");
}

$("file").addEventListener("change", () => {
  state.files = [...$("file").files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  resetGif();
  const n = state.files.length;
  $("picked").textContent = n ? (n === 1 ? state.files[0].name : n + " files selected") : "Choose JPG, PNG, GIF, or a short video.";
  const stills = state.files.filter(f => !isGifFile(f) && !isVideo(f));
  const wantGif = state.files.some(isVideo) || stills.length > 1;
  document.querySelector("input[name=mode][value=" + (wantGif ? "gif" : "send") + "]").checked = true;
  setStatus("");
  updateMode();
});
document.querySelectorAll("input[name=mode]").forEach(r => r.addEventListener("change", () => { setStatus(""); updateMode(); }));
$("fit").addEventListener("change", () => { resetGif(); updateMode(); });
for (const [id, out] of [["delay", "delayOut"], ["fps", "fpsOut"], ["maxsec", "maxsecOut"]])
  $(id).addEventListener("input", () => { $(out).textContent = $(id).value; resetGif(); updateMode(); });

function stamp() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
function fileName(fallback, ext) {
  const raw = $("name").value.trim().replace(/\.(gif|jpe?g|png)$/i, "");
  return (raw || fallback) + ext;
}

$("make").addEventListener("click", async () => {
  if (!state.files.length) { setStatus("Select at least one file first.", "err"); return; }
  setBusy(true);
  resetGif();
  try {
    const fitMode = $("fit").value;
    let frames, delayCs;
    setStatus("Reading frames…");
    const video = state.files.find(isVideo);
    if (video) {
      const fps = +$("fps").value;
      frames = await videoFrames(video, fps, +$("maxsec").value, fitMode, p => setProgress(p * 0.4));
      delayCs = Math.max(2, Math.round(100 / fps));
    } else {
      frames = [];
      for (const f of state.files.slice(0, MAX_FRAMES)) { frames.push(await imageFrame(f, fitMode)); setProgress(frames.length / state.files.length * 0.4); }
      delayCs = Math.max(2, Math.round(+$("delay").value / 10));
    }
    setStatus("Creating GIF (" + frames.length + " frames)...");
    await new Promise(r => setTimeout(r, 30));
    const bytes = encodeGif(frames, delayCs, p => setProgress(0.4 + p * 0.6));
    const blob = new Blob([bytes], { type: "image/gif" });
    state.gif = { blob, url: URL.createObjectURL(blob), frames: frames.length };
    $("preview").src = state.gif.url;
    const kb = Math.round(blob.size / 1024);
    $("gifInfo").textContent = frames.length + " frames, " + kb + " KB" +
      (kb > 290 ? ". GIFs over 300 KB stream from the microSD card and may play less smoothly." : ".");
    setStatus("GIF is ready.", "ok");
  } catch (e) {
    setStatus(e.message || "Could not create GIF.", "err");
  } finally {
    setProgress(null);
    setBusy(false);
    updateMode();
  }
});

function upload(blob, name, onProgress) {
  return new Promise((ok, ko) => {
    const fd = new FormData();
    fd.append("file", blob, name);
    const x = new XMLHttpRequest();
    x.open("POST", "/api/upload");
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => {
      let j = {};
      try { j = JSON.parse(x.responseText); } catch (e) { /* risposta non JSON */ }
      if (x.status === 200) ok(j); else ko(new Error(j.error || "HTTP error " + x.status));
    };
    x.onerror = () => ko(new Error("Connection to the frame lost."));
    x.send(fd);
  });
}

async function stillBlob(file, name) {
  const jpeg = await new Promise(ok => { canvas.toBlob(ok, "image/jpeg", 0.92); });
  if (!jpeg) throw new Error("Could not convert: " + name);
  return jpeg;
}

$("send").addEventListener("click", async () => {
  setBusy(true);
  try {
    const jobs = [];
    if (mode() === "gif") {
      jobs.push({ blob: state.gif.blob, name: fileName("gif-" + stamp(), ".gif") });
    } else {
      if (state.files.some(isVideo)) throw new Error("Choose Create GIF to convert a video.");
      const optimize = $("optimize").checked;
      const single = state.files.length === 1;
      for (const f of state.files) {
        const base = f.name.replace(/\.[^.]+$/, "");
        if (isGifFile(f) || !optimize) {
          jobs.push({ blob: f, name: single ? fileName(base, f.name.slice(base.length) || ".jpg") : f.name });
        } else {
          const bmp = await createImageBitmap(f);
          drawFit(bmp, bmp.width, bmp.height, $("fit").value);
          bmp.close();
          jobs.push({ blob: await stillBlob(f, f.name), name: (single ? fileName(base, "") : base) + ".jpg" });
        }
      }
    }
    for (let i = 0; i < jobs.length; i++) {
      setStatus("Sending " + (i + 1) + "/" + jobs.length + ": " + jobs[i].name);
      await upload(jobs[i].blob, jobs[i].name, p => setProgress((i + p) / jobs.length));
    }
    setStatus(jobs.length === 1 ? "Sent and playing on the frame." : jobs.length + " files sent.", "ok");
    await refresh();
  } catch (e) {
    setStatus(e.message || "Could not send file.", "err");
  } finally {
    setProgress(null);
    setBusy(false);
    updateMode();
  }
});

/* ---------- Elenco sulla cornice ---------- */
async function api(path, params) {
  const r = await fetch(path + (params ? "?" + new URLSearchParams(params) : ""), { method: "POST" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "HTTP error " + r.status);
  return j;
}

function selectedNumbers() {
  return [...document.querySelectorAll("#list input:checked")].map(c => c.dataset.n);
}

function updateDelete() {
  const n = selectedNumbers().length;
  $("delSel").disabled = state.busy || n === 0;
  $("delSel").textContent = n ? "Delete selected (" + n + ")" : "Delete selected";
}

function renderList(j) {
  const ul = $("list");
  ul.replaceChildren();
  state.listCount = j.images.length;
  $("listMsg").textContent = j.images.length ? "" : "No images on the microSD card.";
  j.images.forEach((name, i) => {
    const li = document.createElement("li");
    if (i === j.current) li.className = "now";
    const pick = document.createElement("input");
    pick.type = "checkbox";
    pick.dataset.n = i + 1;
    pick.setAttribute("aria-label", "Select " + name);
    pick.addEventListener("change", updateDelete);
    const label = document.createElement("span");
    label.textContent = name;
    const show = document.createElement("button");
    show.textContent = "Show";
    show.addEventListener("click", () => act(() => api("/api/show", { n: i + 1 })));
    li.append(pick, label, show);
    ul.append(li);
  });
  updateDelete();
}

async function refresh() {
  try {
    const r = await fetch("/api/list", { cache: "no-store" });
    if (!r.ok) throw new Error();
    const list = await r.json();
    if (!W) {
      if (![list.width, list.height].every(side => Number.isInteger(side) && side > 0)) throw new Error();
      W = canvas.width = list.width;
      H = canvas.height = list.height;
      ctx.imageSmoothingQuality = "high";
      $("preview").width = W;
      $("preview").height = H;
      $("optimizeLabel").textContent = "Resize JPG/PNG to " + W + "×" + H;
      updateMode();
    }
    renderList(list);
  } catch (e) {
    $("listMsg").textContent = "Could not load the frame’s image list.";
  }
}

async function act(fn) {
  try { await fn(); setStatus(""); } catch (e) { setStatus(e.message, "err"); }
  await refresh();
}

$("delSel").addEventListener("click", () => {
  const numbers = selectedNumbers();
  if (!numbers.length || !confirm("Delete " + numbers.length + (numbers.length === 1 ? " image?" : " images?"))) return;
  act(() => api("/api/delete", { n: numbers.join(","), count: state.listCount }));
});
$("refresh").addEventListener("click", refresh);
$("next").addEventListener("click", () => act(() => api("/api/next")));
$("prev").addEventListener("click", () => act(() => api("/api/prev")));

updateMode();
refresh();
</script>
</body>
</html>
)rawliteral";
