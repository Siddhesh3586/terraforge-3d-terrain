'use strict';
/* TerraForge — procedural 3D terrain.
   Pure maths first (unit-testable in Node), browser wiring after. */

/* ---------- deterministic PRNG + value noise ---------- */
function hashSeed(n) {
  let x = (n >>> 0) || 1;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  return x >>> 0;
}
function makeRng(seed) {
  let s = hashSeed(seed);
  return function () {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
/* Lattice hash: same (x,y,seed) always gives same value in [0,1). */
function lattice(x, y, seed) {
  let h = hashSeed(seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263));
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function valueNoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const a = lattice(xi, yi, seed), b = lattice(xi + 1, yi, seed);
  const c = lattice(xi, yi + 1, seed), d = lattice(xi + 1, yi + 1, seed);
  const u = smooth(xf), v = smooth(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/* Fractal Brownian motion, normalised to ~[0,1]. */
function fbm(x, y, seed, octaves) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + o * 1013);
    norm += amp; amp *= 0.5; freq *= 2.03;
  }
  return sum / norm;
}

const PRESETS = [
  { id: 'sahyadri', name: 'Sahyadri Ridge', glyph: '⛰️', desc: 'Sharp folded crests, deep green valleys', ridge: 0.85, scale: 3.2, falloff: 0.15, power: 1.25, water: 24 },
  { id: 'himalaya', name: 'Himalaya Wall', glyph: '🏔️', desc: 'Towering snow peaks, brutal relief', ridge: 0.65, scale: 2.4, falloff: 0.05, power: 1.7, water: 18 },
  { id: 'deccan', name: 'Deccan Plateau', glyph: '🌾', desc: 'Flat-topped tableland, gentle edges', ridge: 0.1, scale: 2.0, falloff: 0.1, power: 0.55, water: 20 },
  { id: 'island', name: 'Volcano Island', glyph: '🌋', desc: 'One cone rising out of the sea', ridge: 0.35, scale: 2.6, falloff: 1.0, power: 1.35, water: 30 },
  { id: 'dunes', name: 'Coastal Dunes', glyph: '🏖️', desc: 'Low rolling sand, lots of shoreline', ridge: 0.0, scale: 4.2, falloff: 0.35, power: 0.8, water: 34 },
  { id: 'canyon', name: 'Canyon Country', glyph: '🏜️', desc: 'Terraced rock steps, dry river cuts', ridge: 0.45, scale: 2.8, falloff: 0.05, power: 1.0, water: 12, terrace: 7 }
];

/* Build a heightmap. Returns {grid:Float32Array, size, min, max}. Heights 0..1. */
function buildHeightmap(seed, preset, size, ruggedness) {
  const grid = new Float32Array(size * size);
  const octaves = 3 + Math.round((ruggedness / 100) * 3); // 3..6
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / (size - 1), v = j / (size - 1);
      const n = fbm(u * preset.scale, v * preset.scale, seed, octaves);
      const ridged = 1 - Math.abs(2 * n - 1);           // fold into crests
      let h = n * (1 - preset.ridge) + ridged * preset.ridge;
      h = Math.pow(Math.max(0, h), preset.power);
      if (preset.terrace) h = Math.round(h * preset.terrace) / preset.terrace + (h % (1 / preset.terrace)) * 0.25;
      const dx = u - 0.5, dy = v - 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy) * 2;    // 0 centre → ~1.41 corner
      h *= Math.max(0, 1 - preset.falloff * Math.pow(Math.max(0, dist - 0.35), 1.6) * 1.9);
      grid[j * size + i] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  /* Normalise so every world uses the full height range. */
  const span = (max - min) || 1;
  /* Power curve after normalising: carves real lowlands/valleys so the
     water level has something to flood (raw ridged noise sits too high). */
  for (let k = 0; k < grid.length; k++) grid[k] = Math.pow(Math.max(0,(grid[k] - min) / span), 1.75);
  return { grid, size, min: 0, max: 1 };
}

function terrainStats(hm, waterLevel) {
  const { grid, size } = hm;
  let land = 0, slopeSum = 0, slopeN = 0;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const h = grid[j * size + i];
      if (h > waterLevel) land++;
      if (i > 0 && j > 0) {
        const dx = h - grid[j * size + i - 1];
        const dy = h - grid[(j - 1) * size + i];
        slopeSum += Math.atan(Math.sqrt(dx * dx + dy * dy) * size * 0.20) * 180 / Math.PI;
        slopeN++;
      }
    }
  }
  return {
    landPct: Math.round(land / grid.length * 100),
    avgSlope: Math.round(slopeSum / Math.max(1, slopeN))
  };
}

/* Hypsometric tint ramp: deep water → shore → green → dry → rock → snow. */
const RAMP = [
  [0.00, [38, 84, 96]], [0.16, [64, 122, 116]], [0.20, [196, 178, 118]],
  [0.30, [106, 143, 84]], [0.48, [74, 110, 66]], [0.64, [133, 116, 78]],
  [0.80, [122, 96, 78]], [0.92, [168, 156, 140]], [1.00, [250, 248, 240]]
];
function rampColor(h, shade) {
  let a = RAMP[0], b = RAMP[RAMP.length - 1];
  for (let i = 0; i < RAMP.length - 1; i++) {
    if (h >= RAMP[i][0] && h <= RAMP[i + 1][0]) { a = RAMP[i]; b = RAMP[i + 1]; break; }
  }
  const t = (h - a[0]) / Math.max(1e-6, b[0] - a[0]);
  const c = a[1].map((v, i) => Math.round((v + (b[1][i] - v) * t) * shade));
  return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { hashSeed, makeRng, lattice, valueNoise, fbm, PRESETS, buildHeightmap, terrainStats, rampColor };
}

/* ================= browser wiring ================= */
if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const GRID = 84;
  const state = {
    seed: 3586, preset: PRESETS[0], rugged: 62,
    yaw: -0.7, pitch: 0.92, zoom: 1, mode: 'solid',
    sun: 135, water: 0.16, heightScale: 1,
    flying: false, pin: null, hm: null
  };
  const fromHash = new URLSearchParams(location.hash.slice(1));
  if (fromHash.get('seed')) state.seed = parseInt(fromHash.get('seed'), 10) || state.seed;
  const presetFromHash = PRESETS.find(p => p.id === fromHash.get('preset'));
  if (presetFromHash) state.preset = presetFromHash;

  const canvas = $('terrain'), ctx = canvas.getContext('2d');
  const mapC = $('map2d'), mapCtx = mapC.getContext('2d');
  const profC = $('profile'), profCtx = profC.getContext('2d');
  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function regenerate(announce) {
    state.hm = buildHeightmap(state.seed, state.preset, GRID, state.rugged);
    $('seedInput').value = state.seed;
    $('statSeed').textContent = '#' + state.seed;
    updateStats(); drawMap(); drawProfile(); requestDraw();
    if (announce) toast('⛰️ ' + state.preset.name + ' forged from seed #' + state.seed);
  }
  function updateStats() {
    const s = terrainStats(state.hm, state.water);
    animateCount($('statPeak'), Math.round(420 + state.heightScale * 2380));
    animateCount($('statLand'), s.landPct);
    animateCount($('statSlope'), s.avgSlope);
  }
  function animateCount(el, target) {
    const from = parseInt(el.textContent.replace(/\D/g, ''), 10) || 0;
    const t0 = performance.now();
    (function step(t) {
      const k = Math.min(1, (t - t0) / 650);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (target - from) * e).toLocaleString('en-IN');
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  /* ---------- 3D renderer (software, painter-sorted quads) ---------- */
  let drawQueued = false;
  function requestDraw() {
    if (drawQueued) return; drawQueued = true;
    requestAnimationFrame(() => { drawQueued = false; draw3D(); });
  }
  function fitCanvas(c) {
    const r = c.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return { w, h, dpr };
  }
  function draw3D() {
    if (!state.hm) return;
    const { w, h } = fitCanvas(canvas);
    const { grid, size } = state.hm;
    ctx.clearRect(0, 0, w, h);
    /* sky sun disc */
    const sunRad = state.sun * Math.PI / 180;
    const sx = w * (0.5 + Math.cos(sunRad) * 0.38), sy = h * 0.16;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, h * 0.34);
    glow.addColorStop(0, 'rgba(232,164,65,.55)'); glow.addColorStop(1, 'rgba(232,164,65,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e8a441'; ctx.beginPath(); ctx.arc(sx, sy, Math.max(10, h * 0.028), 0, 7); ctx.fill();

    const cosY = Math.cos(state.yaw), sinY = Math.sin(state.yaw);
    const cosP = Math.cos(state.pitch), sinP = Math.sin(state.pitch);
    const scale = Math.min(w, h) * 0.86 * state.zoom;
    const cx = w / 2, cy = h * 0.56;
    const heightAmp = 0.42 * state.heightScale;
    const px = new Float32Array(size * size), py = new Float32Array(size * size), pd = new Float32Array(size * size);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const x = i / (size - 1) - 0.5, z = j / (size - 1) - 0.5;
        const y = grid[j * size + i] * heightAmp;
        const rx = x * cosY - z * sinY, rz = x * sinY + z * cosY;
        const ry = y * cosP - rz * sinP;
        const depth = y * sinP + rz * cosP;
        px[j * size + i] = cx + rx * scale;
        py[j * size + i] = cy - ry * scale;
        pd[j * size + i] = depth;
      }
    }
    const sunVec = [Math.cos(sunRad), 0.85, Math.sin(sunRad)];
    const quads = [];
    for (let j = 0; j < size - 1; j++) {
      for (let i = 0; i < size - 1; i++) {
        const a = j * size + i, b = a + 1, c = a + size, d = c + 1;
        quads.push([pd[a] + pd[b] + pd[c] + pd[d], a, b, d, c, i, j]);
      }
    }
    quads.sort((p, q) => p[0] - q[0]);
    const waterY = state.water;
    for (const q of quads) {
      const [, a, b, d, c, i, j] = q;
      const hAvg = (grid[a] + grid[b] + grid[c] + grid[d]) / 4;
      ctx.beginPath();
      ctx.moveTo(px[a], py[a]); ctx.lineTo(px[b], py[b]); ctx.lineTo(px[d], py[d]); ctx.lineTo(px[c], py[c]);
      ctx.closePath();
      if (state.mode === 'wire') {
        ctx.strokeStyle = 'rgba(61,90,60,.55)'; ctx.lineWidth = 1; ctx.stroke(); continue;
      }
      /* face normal from height gradient, dotted with sun */
      const gx = (grid[j * size + Math.min(size - 1, i + 1)] - grid[j * size + i]) * size * heightAmp;
      const gz = (grid[Math.min(size - 1, j + 1) * size + i] - grid[j * size + i]) * size * heightAmp;
      let nx = -gx, ny = 1, nz = -gz;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
      /* rotate normal by yaw so light stays fixed in world space */
      const rnx = nx * cosY - nz * sinY, rnz = nx * sinY + nz * cosY;
      const diff = Math.max(0, rnx * sunVec[0] + ny * sunVec[1] + rnz * sunVec[2]);
      const shade = 0.55 + diff * 0.62;
      if (hAvg <= waterY) {
        const depthShade = 0.75 + (hAvg / Math.max(waterY, 0.01)) * 0.35;
        ctx.fillStyle = rampColor(Math.min(hAvg, 0.16), shade * depthShade);
      } else if (state.mode === 'contour') {
        const band = Math.floor(hAvg * 14) % 2 === 0;
        ctx.fillStyle = rampColor(hAvg, shade * (band ? 1 : 0.82));
      } else {
        ctx.fillStyle = rampColor(hAvg, shade);
      }
      ctx.fill();
      if (state.mode === 'contour' && Math.abs((hAvg * 14) % 1) < 0.09) {
        ctx.strokeStyle = 'rgba(120,64,32,.5)'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    /* survey pin flag */
    if (state.pin) {
      const idx = state.pin.j * size + state.pin.i;
      ctx.strokeStyle = '#b4552d'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(px[idx], py[idx]); ctx.lineTo(px[idx], py[idx] - h * 0.09); ctx.stroke();
      ctx.fillStyle = '#b4552d';
      ctx.beginPath(); ctx.moveTo(px[idx], py[idx] - h * 0.09);
      ctx.lineTo(px[idx] + h * 0.045, py[idx] - h * 0.078); ctx.lineTo(px[idx], py[idx] - h * 0.066);
      ctx.closePath(); ctx.fill();
    }
    $('compassNeedle').style.transform = 'rotate(' + (-state.yaw * 180 / Math.PI - 90) + 'deg)';
  }

  /* ---------- 2D contour map + profile ---------- */
  function drawMap() {
    const { grid, size } = state.hm;
    const S = 420; mapC.width = S; mapC.height = S;
    const cell = S / size;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const h = grid[j * size + i];
      mapCtx.fillStyle = rampColor(h <= state.water ? Math.min(h, 0.16) : h, 1);
      mapCtx.fillRect(i * cell, j * cell, cell + 1, cell + 1);
    }
    /* contour lines: mark cells crossing each level band */
    mapCtx.fillStyle = 'rgba(90,52,26,.55)';
    for (let j = 0; j < size - 1; j++) for (let i = 0; i < size - 1; i++) {
      const h = grid[j * size + i];
      const band = Math.floor(h * 12);
      if (Math.floor(grid[j * size + i + 1] * 12) !== band || Math.floor(grid[(j + 1) * size + i] * 12) !== band) {
        mapCtx.fillRect(i * cell, j * cell, 1.6, 1.6);
      }
    }
    /* graticule */
    mapCtx.strokeStyle = 'rgba(34,48,31,.25)'; mapCtx.lineWidth = 1;
    for (let k = 1; k < 6; k++) {
      mapCtx.beginPath(); mapCtx.moveTo(S * k / 6, 0); mapCtx.lineTo(S * k / 6, S); mapCtx.stroke();
      mapCtx.beginPath(); mapCtx.moveTo(0, S * k / 6); mapCtx.lineTo(S, S * k / 6); mapCtx.stroke();
    }
    if (state.pin) {
      const x = state.pin.i / (size - 1) * S, y = state.pin.j / (size - 1) * S;
      mapCtx.strokeStyle = '#b4552d'; mapCtx.lineWidth = 2.5;
      mapCtx.beginPath(); mapCtx.arc(x, y, 9, 0, 7); mapCtx.stroke();
      mapCtx.beginPath(); mapCtx.moveTo(x - 14, y); mapCtx.lineTo(x + 14, y);
      mapCtx.moveTo(x, y - 14); mapCtx.lineTo(x, y + 14); mapCtx.stroke();
    }
  }
  function drawProfile() {
    const { grid, size } = state.hm;
    const W = 640, H = 168; profC.width = W; profC.height = H;
    profCtx.clearRect(0, 0, W, H);
    const mid = Math.floor(size / 2);
    profCtx.beginPath();
    for (let i = 0; i < size; i++) {
      const x = i / (size - 1) * W, y = H - 8 - grid[mid * size + i] * (H - 26);
      i === 0 ? profCtx.moveTo(x, y) : profCtx.lineTo(x, y);
    }
    profCtx.lineTo(W, H); profCtx.lineTo(0, H); profCtx.closePath();
    profCtx.fillStyle = 'rgba(61,90,60,.35)'; profCtx.fill();
    profCtx.strokeStyle = '#3d5a3c'; profCtx.lineWidth = 2.5; profCtx.stroke();
    const wy = H - 8 - state.water * (H - 26);
    profCtx.strokeStyle = '#26606e'; profCtx.setLineDash([6, 5]); profCtx.lineWidth = 1.6;
    profCtx.beginPath(); profCtx.moveTo(0, wy); profCtx.lineTo(W, wy); profCtx.stroke();
    profCtx.setLineDash([]);
    profCtx.fillStyle = '#4c5a45'; profCtx.font = '600 15px "IBM Plex Mono", monospace';
    profCtx.fillText('W', 6, 20); profCtx.fillText('E', W - 20, 20);
  }

  /* ---------- interaction: orbit / zoom / flyover ---------- */
  const pointers = new Map(); let lastPinch = 0;
  canvas.addEventListener('pointerdown', (e) => { pointers.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const [lx, ly] = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) {
      state.yaw += (e.clientX - lx) * 0.008;
      state.pitch = Math.max(0.25, Math.min(1.35, state.pitch + (e.clientY - ly) * 0.005));
      stopFly(); requestDraw();
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      if (lastPinch) state.zoom = Math.max(0.55, Math.min(2.2, state.zoom * dist / lastPinch));
      lastPinch = dist; requestDraw();
    }
  });
  const release = (e) => { pointers.delete(e.pointerId); lastPinch = 0; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    state.zoom = Math.max(0.55, Math.min(2.2, state.zoom * (e.deltaY < 0 ? 1.09 : 0.92)));
    requestDraw();
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const step = 0.12;
    if (e.key === 'ArrowLeft') state.yaw -= step;
    else if (e.key === 'ArrowRight') state.yaw += step;
    else if (e.key === 'ArrowUp') state.pitch = Math.min(1.35, state.pitch + 0.06);
    else if (e.key === 'ArrowDown') state.pitch = Math.max(0.25, state.pitch - 0.06);
    else return;
    e.preventDefault(); stopFly(); requestDraw();
  });

  let flyRaf = 0, flyT = 0;
  function stopFly() {
    if (!state.flying) return;
    state.flying = false; cancelAnimationFrame(flyRaf);
    $('flyBtn').textContent = '▶ Start flyover';
  }
  $('flyBtn').addEventListener('click', () => {
    if (state.flying) { stopFly(); return; }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { toast('Reduced motion is on — drag to orbit instead 🧭'); return; }
    state.flying = true; $('flyBtn').textContent = '⏸ Stop flyover';
    let last = performance.now();
    (function fly(now) {
      if (!state.flying) return;
      const dt = Math.min(50, now - last); last = now; flyT += dt * 0.001;
      state.yaw += dt * 0.00016;
      state.pitch = 0.92 + Math.sin(flyT * 0.45) * 0.22;
      state.zoom = 1.12 + Math.sin(flyT * 0.3) * 0.18;
      draw3D();
      flyRaf = requestAnimationFrame(fly);
    })(last);
  });

  /* ---------- controls ---------- */
  const presetList = $('presetList');
  PRESETS.forEach(p => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'preset'; b.dataset.id = p.id;
    b.setAttribute('aria-pressed', String(p.id === state.preset.id));
    b.innerHTML = '<span><b></b><span></span></span><span class="glyph" aria-hidden="true"></span>';
    b.querySelector('b').textContent = p.name;
    b.querySelectorAll('span')[1].textContent = p.desc;
    b.querySelector('.glyph').textContent = p.glyph;
    b.addEventListener('click', () => {
      state.preset = p; state.water = p.water / 100;
      $('waterRange').value = p.water;
      presetList.querySelectorAll('.preset').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.id === p.id)));
      regenerate(true);
    });
    presetList.appendChild(b);
  });
  function newRandomWorld() {
    state.seed = Math.floor(Math.random() * 900000) + 1000;
    regenerate(true);
  }
  $('regenBtn').addEventListener('click', () => regenerate(true));
  $('randomTop').addEventListener('click', newRandomWorld);
  $('seedGo').addEventListener('click', () => {
    const v = parseInt($('seedInput').value.replace(/\D/g, ''), 10);
    if (!v) { toast('Seed ek number hona chahiye — e.g. 3586'); return; }
    state.seed = v; regenerate(true);
  });
  $('seedInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('seedGo').click(); });
  $('roughRange').addEventListener('input', (e) => { state.rugged = +e.target.value; });
  $('roughRange').addEventListener('change', () => regenerate(false));
  $('sunRange').addEventListener('input', (e) => { state.sun = +e.target.value; requestDraw(); });
  $('waterRange').addEventListener('input', (e) => {
    state.water = +e.target.value / 100; updateStats(); drawMap(); drawProfile(); requestDraw();
  });
  $('heightRange').addEventListener('input', (e) => {
    state.heightScale = +e.target.value / 100; updateStats(); requestDraw();
  });
  document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
    state.mode = b.dataset.mode;
    document.querySelectorAll('.seg button').forEach(el => el.setAttribute('aria-pressed', String(el === b)));
    requestDraw();
  }));

  mapC.addEventListener('pointerdown', (e) => {
    const r = mapC.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    const size = GRID;
    const i = Math.max(0, Math.min(size - 1, Math.round(u * (size - 1))));
    const j = Math.max(0, Math.min(size - 1, Math.round(v * (size - 1))));
    state.pin = { i, j };
    const h = state.hm.grid[j * size + i];
    const gx = state.hm.grid[j * size + Math.min(size - 1, i + 1)] - state.hm.grid[j * size + Math.max(0, i - 1)];
    const gy = state.hm.grid[Math.min(size - 1, j + 1) * size + i] - state.hm.grid[Math.max(0, j - 1) * size + i];
    const slope = Math.round(Math.atan(Math.hypot(gx, gy) * size * 0.28) * 180 / Math.PI);
    const metres = Math.round(h * (420 + state.heightScale * 2380));
    const gridRef = String.fromCharCode(65 + Math.floor(u * 6)) + (Math.floor(v * 6) + 1);
    $('pinReadout').textContent = '📍 Grid ' + gridRef + ' · elevation ' + metres.toLocaleString('en-IN') + ' m · slope ' + slope + '° · ' +
      (h <= state.water ? 'under water 🌊' : h > 0.85 ? 'snow line ke upar ❄️' : 'dry land ✓');
    drawMap(); requestDraw();
  });

  /* ---------- saved worlds ---------- */
  const KEY = 'terraforge-worlds-v1';
  function loadWorlds() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } }
  function renderWorlds() {
    const worlds = loadWorlds(), list = $('worldList');
    list.innerHTML = '';
    $('worldEmpty').style.display = worlds.length ? 'none' : '';
    worlds.forEach((wd, idx) => {
      const row = document.createElement('div'); row.className = 'world';
      const img = document.createElement('img'); img.src = wd.thumb; img.alt = '';
      const meta = document.createElement('div'); meta.className = 'meta';
      const b = document.createElement('b'); b.textContent = wd.name;
      const s = document.createElement('span'); s.textContent = 'seed #' + wd.seed + ' · ' + wd.preset;
      meta.append(b, s);
      const open = document.createElement('button'); open.type = 'button'; open.textContent = 'Open';
      open.addEventListener('click', () => {
        state.seed = wd.seed;
        state.preset = PRESETS.find(p => p.id === wd.presetId) || PRESETS[0];
        state.water = wd.water; $('waterRange').value = Math.round(wd.water * 100);
        presetList.querySelectorAll('.preset').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.id === state.preset.id)));
        regenerate(true); window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      const del = document.createElement('button'); del.type = 'button'; del.textContent = '✕';
      del.setAttribute('aria-label', 'Delete ' + wd.name);
      del.addEventListener('click', () => {
        const all = loadWorlds(); all.splice(idx, 1);
        localStorage.setItem(KEY, JSON.stringify(all)); renderWorlds(); toast('World hata diya');
      });
      row.append(img, meta, open, del); list.appendChild(row);
    });
  }
  $('saveWorld').addEventListener('click', () => {
    const worlds = loadWorlds();
    if (worlds.some(w => w.seed === state.seed && w.presetId === state.preset.id)) { toast('Ye world pehle se saved hai ✓'); return; }
    const thumbC = document.createElement('canvas'); thumbC.width = 92; thumbC.height = 92;
    thumbC.getContext('2d').drawImage(mapC, 0, 0, 92, 92);
    worlds.unshift({
      name: state.preset.name + ' #' + state.seed, seed: state.seed,
      preset: state.preset.name, presetId: state.preset.id, water: state.water,
      thumb: thumbC.toDataURL('image/png')
    });
    localStorage.setItem(KEY, JSON.stringify(worlds.slice(0, 12)));
    renderWorlds(); toast('🗺️ World saved — seed #' + state.seed);
  });
  $('exportPng').addEventListener('click', () => {
    draw3D();
    const a = document.createElement('a');
    a.download = 'terraforge-' + state.preset.id + '-' + state.seed + '.png';
    a.href = canvas.toDataURL('image/png'); a.click();
    toast('⬇ PNG export ho gaya');
  });
  $('copySeed').addEventListener('click', async () => {
    const url = location.origin + location.pathname + '#seed=' + state.seed + '&preset=' + state.preset.id;
    try { await navigator.clipboard.writeText(url); toast('⧉ Seed link copied — same mountains, anywhere'); }
    catch { toast(url); }
  });

  window.addEventListener('resize', requestDraw);
  state.water = state.preset.water / 100;
  $('waterRange').value = state.preset.water;
  regenerate(false);
  renderWorlds();
}
