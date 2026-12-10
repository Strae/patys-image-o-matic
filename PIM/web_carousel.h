// SPDX-FileCopyrightText: 2026 Strae (https://github.com/Strae)
// SPDX-License-Identifier: MIT

#pragma once

#include <pgmspace.h>

// Pagina "Carousel" (GET /carousel): mostra l'immagine che la cornice sta visualizzando e la
// tiene sincronizzata (polling di /api/state ogni secondo), con precedente / successiva,
// stop e velocita 0.5x / 1x / 2x. La sincronizzazione e a livello di immagine e di stato:
// una GIF animata nel browser non e allineata frame per frame con quella sul display.
static const char WEB_CAROUSEL_HTML[] PROGMEM = R"rawliteral(<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PIM · Carousel</title>
<style>
:root{--bg:#f4f4f1;--card:#fff;--ink:#1c1c1a;--mute:#6b6b66;--line:#dcdcd5;--acc:#c2410c;--accink:#fff;--err:#b91c1c}
@media(prefers-color-scheme:dark){:root{--bg:#161614;--card:#21211e;--ink:#ecece6;--mute:#9a9a92;--line:#37372f;--acc:#fb923c;--accink:#1c1209;--err:#f87171}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,sans-serif}
main{max-width:560px;margin:0 auto;padding:16px}
header{display:flex;align-items:baseline;justify-content:space-between;margin:4px 0 16px}
h1{font-size:1.3rem;margin:0}
nav{display:flex;gap:16px;font-size:.95rem}
a{color:var(--acc)}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:16px}
button{font:inherit;min-height:44px;padding:0 16px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer}
button.primary{background:var(--acc);color:var(--accink);border-color:var(--acc);font-weight:600}
button:disabled{opacity:.45;cursor:default}
.view{--ar:1;aspect-ratio:var(--ar);width:min(100%,calc(60vh * var(--ar)));margin:0 auto;background:#000;border-radius:8px;overflow:hidden;display:flex;align-items:center;justify-content:center}
.view img{width:100%;height:100%;object-fit:contain;display:block}
.view span{color:#9a9a92;padding:16px;text-align:center}
#caption{margin:12px 0 0;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#state{margin:2px 0 0;text-align:center;color:var(--mute);font-size:.9rem;min-height:1.3em}
.controls{display:grid;grid-template-columns:1fr 1.4fr 1fr;gap:8px;margin-top:16px}
.speed{display:flex;gap:8px;margin-top:12px}
.speed label{flex:1;text-align:center;border:1px solid var(--line);border-radius:8px;padding:10px 0;cursor:pointer}
.speed input{position:absolute;opacity:0}
.speed label:has(input:checked){background:var(--acc);color:var(--accink);border-color:var(--acc);font-weight:600}
.speed label:has(input:focus-visible){outline:2px solid var(--ink);outline-offset:2px}
.bright{width:100%;margin-top:8px;accent-color:var(--acc)}
.speed-title{margin:16px 0 0;font-size:.9rem;color:var(--mute)}
.chips{display:flex;gap:8px;overflow-x:auto;padding:4px 0 8px;scroll-snap-type:x proximity}
.chips button{flex:none;min-height:40px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;scroll-snap-align:start}
.chips button[aria-current=true]{border-color:var(--acc);box-shadow:inset 0 0 0 1px var(--acc);font-weight:600}
#msg{color:var(--err);min-height:1.4em;margin:8px 0 0;font-size:.95rem}
</style>
</head>
<body>
<main>
<header>
  <h1>Carousel</h1>
  <nav><a href="/">Studio</a><a href="/upload">Upload</a></nav>
</header>

<section aria-label="Now playing">
  <div class="view" id="view"><span id="empty">No images on the microSD card.</span><img id="pic" alt="Image playing on the frame" hidden></div>
  <p id="caption"></p>
  <p id="state" aria-live="polite"></p>

  <div class="controls">
    <button id="prev" aria-label="Previous image">&#9664; Prev</button>
    <button id="pause" class="primary" aria-label="Pause">&#10074;&#10074; Pause</button>
    <button id="next" aria-label="Next image">Next &#9654;</button>
  </div>

  <p class="speed-title" id="speedTitle">Speed</p>
  <div class="speed" role="radiogroup" aria-labelledby="speedTitle">
    <label><input type="radio" name="speed" value="50">0.5×</label>
    <label><input type="radio" name="speed" value="100" checked>1×</label>
    <label><input type="radio" name="speed" value="200">2×</label>
  </div>
  <p class="speed-title"><label for="bright">Brightness <span id="brightVal"></span></label></p>
  <input type="range" id="bright" class="bright" min="5" max="100" step="5" value="100">
  <p id="msg" role="status"></p>
</section>

<section aria-label="All images">
  <div class="chips" id="chips"></div>
</section>
</main>

<script>
"use strict";
const $ = id => document.getElementById(id);
let state = null, shown = "", listCount = -1;

function setMsg(text) { $("msg").textContent = text; }

async function call(path, params) {
  const r = await fetch(path + (params ? "?" + new URLSearchParams(params) : ""), { method: "POST" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "HTTP error " + r.status);
  return j;
}

async function loadChips() {
  const r = await fetch("/api/list", { cache: "no-store" });
  if (!r.ok) return;
  const j = await r.json();
  listCount = j.images.length;
  const box = $("chips");
  box.replaceChildren();
  j.images.forEach((name, i) => {
    const b = document.createElement("button");
    b.textContent = (i + 1) + ". " + name;
    b.dataset.i = i;
    b.addEventListener("click", () => act(() => call("/api/show", { n: i + 1 })));
    box.append(b);
  });
  markChips();
}

function markChips() {
  for (const b of $("chips").children) {
    const now = state && +b.dataset.i === state.current;
    if (now) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
  }
}

function render(s) {
  state = s;
  $("view").style.setProperty("--ar", s.width + " / " + s.height);
  const has = s.current >= 0;
  $("pic").hidden = !has;
  $("empty").hidden = has;
  if (has) {
    const key = s.current + ":" + s.name;
    if (key !== shown) {
      shown = key;
      $("pic").src = "/api/image?n=" + (s.current + 1) + "&v=" + encodeURIComponent(s.name);
    }
  } else {
    shown = "";
    $("pic").removeAttribute("src");
  }
  $("caption").textContent = has ? (s.current + 1) + "/" + s.count + " · " + s.name : "";
  $("state").textContent = has ? (s.paused ? "Paused" : "Playing") : "";
  const p = $("pause");
  p.innerHTML = s.paused ? "&#9654; Resume" : "&#10074;&#10074; Pause";
  p.setAttribute("aria-label", s.paused ? "Resume" : "Pause");
  for (const r of document.querySelectorAll("input[name=speed]")) r.checked = +r.value === s.speed;
  if (document.activeElement !== $("bright") && s.brightness) $("bright").value = s.brightness;
  $("brightVal").textContent = $("bright").value + "%";
  for (const id of ["prev", "next", "pause"]) $(id).disabled = !has;
  if (s.count !== listCount) loadChips(); else markChips();
}

async function poll() {
  if (document.hidden) return;
  try {
    const r = await fetch("/api/state", { cache: "no-store" });
    if (!r.ok) throw new Error();
    render(await r.json());
    setMsg("");
  } catch (e) {
    setMsg("Could not reach the frame.");
  }
}

async function act(fn) {
  try { setMsg(""); await fn(); } catch (e) { setMsg(e.message); }
  await poll();
}

$("prev").addEventListener("click", () => act(() => call("/api/prev")));
$("next").addEventListener("click", () => act(() => call("/api/next")));
$("pause").addEventListener("click", () => act(() => call("/api/pause", { on: state && state.paused ? 0 : 1 })));
for (const r of document.querySelectorAll("input[name=speed]"))
  r.addEventListener("change", () => act(() => call("/api/speed", { x: r.value })));
$("bright").addEventListener("input", () => { $("brightVal").textContent = $("bright").value + "%"; });
$("bright").addEventListener("change", () => act(() => call("/api/brightness", { v: $("bright").value })));

document.addEventListener("visibilitychange", poll);
setInterval(poll, 1000);
poll();
</script>
</body>
</html>
)rawliteral";
