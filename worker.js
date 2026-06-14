/**
 * Black Hole Password Generator — Cloudflare Worker
 *
 * Real data source: NASA Swift/BAT Hard X-ray Transient Monitor
 *   https://swift.gsfc.nasa.gov/results/transients/CygX-1.lc.txt
 *
 * One source: Cygnus X-1, the brightest stellar-mass black hole binary in X-rays.
 * Real measurements: daily X-ray flux at 15–50 keV from the Swift satellite.
 * Each row = MJD, rate (counts/cm²/s), error, year, day-of-year, etc.
 *
 * The Worker:
 *   - Proxies Swift BAT (which has no CORS headers)
 *   - Parses the fixed-width text into JSON
 *   - Caches in the Cloudflare edge cache for 6 hours
 *   - Serves the parsed light curve + a "current flux" snapshot
 *   - Serves the HTML dashboard at /
 *
 * Routes:
 *   GET /                   → dashboard
 *   GET /api/flux           → { mjd, rate, err, snr, date_iso, ... }
 *   GET /api/lightcurve     → full parsed light curve (last N points)
 */

const SWIFT_BAT_URL = 'https://swift.gsfc.nasa.gov/results/transients/CygX-1.lc.txt';
const SOURCE_NAME = 'Cygnus X-1';
const CACHE_TTL_SECONDS = 6 * 60 * 60; // 6 hours (Swift updates daily at best)

// ============================================================
// Swift BAT light curve parser
// ============================================================

/**
 * Parse the Swift/BAT light curve text format.
 * Columns (whitespace-separated):
 *   0: MJD
 *   1: rate (counts/cm²/s, 15–50 keV)
 *   2: rate error
 *   3: year
 *   4: day of year
 *   5–11: additional flux band data
 */
function parseSwiftBAT(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 5) continue;
    const mjd = parseFloat(parts[0]);
    const rate = parseFloat(parts[1]);
    const err = parseFloat(parts[2]);
    if (isNaN(mjd) || isNaN(rate) || isNaN(err)) continue;
    rows.push({
      mjd,
      rate,
      err,
      year: parseInt(parts[3]),
      doy: parseInt(parts[4]),
    });
  }
  return rows;
}

/** Convert Modified Julian Date to ISO date string. */
function mjdToISO(mjd) {
  // MJD 0 = 1858-11-17 00:00:00 UTC
  const epochMs = Date.UTC(1858, 10, 17);
  const ms = epochMs + mjd * 86400 * 1000;
  return new Date(ms).toISOString();
}

// ============================================================
// Data fetch with edge caching
// ============================================================

async function fetchSwiftBAT(ctx) {
  const cache = caches.default;
  const cacheKey = new Request(SWIFT_BAT_URL, { method: 'GET' });

  let cached = await cache.match(cacheKey);
  if (cached) {
    const text = await cached.text();
    return { text, fromCache: true };
  }

  const response = await fetch(SWIFT_BAT_URL, {
    cf: { cacheTtl: CACHE_TTL_SECONDS, cacheEverything: true },
  });
  if (!response.ok) {
    throw new Error(`Swift BAT fetch failed: HTTP ${response.status}`);
  }
  const text = await response.text();

  // Cache the parsed response
  const cacheResponse = new Response(text, {
    headers: {
      'content-type': 'text/plain',
      'cache-control': `public, max-age=${CACHE_TTL_SECONDS}`,
    },
  });
  ctx.waitUntil(cache.put(cacheKey, cacheResponse));

  return { text, fromCache: false };
}

// ============================================================
// API handlers
// ============================================================

async function handleFlux(request, ctx) {
  const { text, fromCache } = await fetchSwiftBAT(ctx);
  const rows = parseSwiftBAT(text);
  if (!rows.length) {
    return jsonResponse({ error: 'no data parsed' }, 502);
  }
  const latest = rows[rows.length - 1];
  const snr = latest.err > 0 ? latest.rate / latest.err : 0;

  return jsonResponse({
    source: SOURCE_NAME,
    mjd: latest.mjd,
    date_iso: mjdToISO(latest.mjd),
    rate: latest.rate,
    error: latest.err,
    snr,
    detected: snr > 3,
    units: 'counts cm^-2 s^-1 (15-50 keV)',
    instrument: 'Swift/BAT',
    total_observations: rows.length,
    cache_status: fromCache ? 'HIT' : 'MISS',
    fetched_at: new Date().toISOString(),
    source_url: SWIFT_BAT_URL,
  });
}

async function handleLightCurve(request, ctx) {
  const url = new URL(request.url);
  const limit = Math.min(parseInt(url.searchParams.get('limit')) || 100, 1000);

  const { text, fromCache } = await fetchSwiftBAT(ctx);
  const rows = parseSwiftBAT(text);
  const recent = rows.slice(-limit);

  return jsonResponse({
    source: SOURCE_NAME,
    instrument: 'Swift/BAT',
    points: recent.length,
    total_observations: rows.length,
    cache_status: fromCache ? 'HIT' : 'MISS',
    data: recent.map(r => ({
      mjd: r.mjd,
      date_iso: mjdToISO(r.mjd),
      rate: r.rate,
      error: r.err,
    })),
  });
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'public, max-age=300',
    },
  });
}

// ============================================================
// Dashboard HTML — uses real Swift BAT data via /api/flux
// ============================================================

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Black Hole Password Generator — Cygnus X-1</title>
<style>
  :root {
    --bg: #0d0d10;
    --surface: #16161b;
    --surface-2: #1e1e25;
    --border: rgba(255,255,255,0.08);
    --border-2: rgba(255,255,255,0.15);
    --text: #e8e8ea;
    --text-2: #9a9aa3;
    --text-3: #6a6a73;
    --accent: #7F77DD;
    --success: #5DCAA5;
    --danger: #E24B4A;
    --info: #378ADD;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
    font-size: 15px;
    line-height: 1.5;
    padding: 24px;
    max-width: 760px;
    margin: 0 auto;
  }
  h1 { font-size: 22px; font-weight: 500; margin: 0; }
  p { color: var(--text-2); font-size: 13px; margin: 0; }
  button {
    font-family: inherit; font-size: 14px;
    background: transparent; color: var(--text);
    border: 0.5px solid var(--border-2); border-radius: 8px;
    padding: 8px 14px; cursor: pointer;
    transition: background 0.15s, border-color 0.15s, transform 0.05s;
  }
  button:hover { background: var(--surface-2); }
  button:active { transform: scale(0.98); }
  input[type="range"] {
    -webkit-appearance: none; appearance: none;
    height: 4px; background: var(--border-2); border-radius: 2px;
  }
  input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none; width: 18px; height: 18px;
    border-radius: 50%; background: var(--text); cursor: pointer;
  }
  input[type="range"]::-moz-range-thumb {
    width: 18px; height: 18px; border-radius: 50%;
    background: var(--text); cursor: pointer; border: none;
  }
  input[type="checkbox"] { accent-color: var(--accent); width: 14px; height: 14px; }

  .header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 4px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--text-3); transition: background 0.3s; }
  .dot.live { background: var(--success); }
  .dot.stopped { background: var(--danger); }
  .dot.loading { background: var(--info); animation: pulse 1s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.4; } }

  .card { background: var(--surface); border: 0.5px solid var(--border); border-radius: 12px; padding: 18px 20px; margin-bottom: 14px; }
  .surface-2 { background: var(--surface-2); border-radius: 8px; padding: 14px; margin-bottom: 14px; }

  .pw-display {
    display: block; font-family: var(--mono);
    font-size: 22px; font-weight: 500; letter-spacing: 0.5px;
    word-break: break-all; padding: 14px 6px; min-height: 32px;
    border-radius: 4px; transition: background 0.3s;
  }
  .flash { background: rgba(93,202,165,0.18) !important; }

  .countdown-bar-bg { height: 4px; background: var(--border-2); border-radius: 2px; overflow: hidden; }
  .countdown-bar { height: 100%; width: 0%; background: var(--info); transition: width 0.15s linear, background 0.2s; }

  .btn-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 14px; }
  .btn-stop { color: var(--danger); border-color: rgba(226,75,74,0.4); }
  .btn-stop:hover { background: rgba(226,75,74,0.1); }
  .btn-resume { color: var(--success); border-color: rgba(93,202,165,0.4); }
  .btn-resume:hover { background: rgba(93,202,165,0.1); }

  .options { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; }
  .options label { display: flex; align-items: center; gap: 6px; cursor: pointer; user-select: none; }

  .stat-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; }
  .stat { background: var(--surface-2); border-radius: 8px; padding: 12px 14px; }
  .stat-label { font-size: 11px; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; }
  .stat-value { font-size: 18px; font-weight: 500; font-family: var(--mono); }
  .stat-sub { font-size: 11px; color: var(--text-3); margin-top: 2px; }

  code { font-family: var(--mono); }
  .note { font-size: 12px; color: var(--text-3); margin-top: 12px; }
  .note a { color: var(--info); text-decoration: none; }
  .note a:hover { text-decoration: underline; }
</style>
</head>
<body>

<div class="header">
  <div style="display: flex; align-items: center; gap: 10px;">
    <div class="dot loading" id="dot"></div>
    <h1>Black Hole Password Generator</h1>
  </div>
  <div style="font-size: 13px; color: var(--text-2);">
    Source: <strong style="color: var(--text);">Cygnus X-1</strong>
  </div>
</div>
<p>Password rotates each Swift/BAT observation cycle. Real X-ray flux from the Swift satellite seeds the password.</p>

<!-- Live data status -->
<div class="stat-row" style="margin-top: 18px;">
  <div class="stat">
    <div class="stat-label">X-ray flux (15–50 keV)</div>
    <div class="stat-value" id="flux">loading…</div>
    <div class="stat-sub" id="flux-sub">fetching from Swift/BAT</div>
  </div>
  <div class="stat">
    <div class="stat-label">Last observation</div>
    <div class="stat-value" id="obs-date">—</div>
    <div class="stat-sub" id="obs-sub">MJD —</div>
  </div>
</div>

<!-- Password display -->
<div class="card">
  <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
    <div style="font-size: 13px; color: var(--text-2);">🔑 Current password</div>
    <div style="font-size: 12px; color: var(--text-3);" id="tick-label">tick —</div>
  </div>
  <code class="pw-display" id="pw">—</code>

  <div style="display: flex; justify-content: space-between; font-size: 11px; color: var(--text-3); margin: 8px 0 4px;">
    <span id="state-label">initializing</span>
    <span id="cd-label">next in —</span>
  </div>
  <div class="countdown-bar-bg"><div class="countdown-bar" id="cd-bar"></div></div>

  <div class="btn-row">
    <button class="btn-stop" id="stop">⏹ Stop</button>
    <button id="resume" class="btn-resume" style="display: none;">▶ Resume</button>
    <button id="copy">📋 Copy</button>
    <button id="regen">🔄 New now</button>
  </div>
</div>

<!-- Settings -->
<div class="surface-2">
  <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px;">
    <label style="font-size: 13px; color: var(--text-2); min-width: 50px;">Length</label>
    <input type="range" min="8" max="48" value="20" step="1" id="len" style="flex: 1;" />
    <span style="font-size: 14px; font-weight: 500; min-width: 24px; text-align: right;" id="len-out">20</span>
  </div>
  <div class="options">
    <label><input type="checkbox" id="opt-upper" checked /> A–Z</label>
    <label><input type="checkbox" id="opt-lower" checked /> a–z</label>
    <label><input type="checkbox" id="opt-digit" checked /> 0–9</label>
    <label><input type="checkbox" id="opt-symbol" checked /> !@#$</label>
  </div>
</div>

<div class="note">
  ℹ️ Data: <a href="https://swift.gsfc.nasa.gov/results/transients/CygX-1.html" target="_blank" rel="noopener">Swift/BAT Hard X-ray Transient Monitor</a> · Cygnus X-1 ·
  Updates every few days · Display ticks downsample real periodicity for readable rotation.
</div>

<script>
// ============================================================
// State
// ============================================================
const TICK_SECONDS = 8; // display rotation cadence
let mode = 'running';
let lastTick = -1;
let liveData = null; // populated by /api/flux

// ============================================================
// Fetch real flux data from the Worker
// ============================================================
async function loadFlux() {
  try {
    const res = await fetch('/api/flux', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    liveData = await res.json();

    const rate = liveData.rate;
    const err = liveData.error;
    const snr = liveData.snr;
    document.getElementById('flux').textContent = rate.toFixed(4);
    document.getElementById('flux-sub').textContent =
      '± ' + err.toFixed(4) + ' · ' + snr.toFixed(1) + 'σ' + (liveData.detected ? ' detected' : ' below threshold');

    const date = liveData.date_iso.slice(0, 10);
    document.getElementById('obs-date').textContent = date;
    document.getElementById('obs-sub').textContent = 'MJD ' + liveData.mjd.toFixed(0) + ' · ' + liveData.cache_status;

    document.getElementById('dot').className = 'dot live';
    document.getElementById('state-label').textContent = 'running · live data';
  } catch (e) {
    document.getElementById('flux').textContent = 'error';
    document.getElementById('flux-sub').textContent = e.message;
    document.getElementById('dot').className = 'dot stopped';
    document.getElementById('state-label').textContent = 'data fetch failed';
  }
}

// Refresh flux every 30 minutes (Swift only updates every few days)
loadFlux();
setInterval(loadFlux, 30 * 60 * 1000);

// ============================================================
// Password generation — seeded by REAL flux measurements
// ============================================================
function buildPool() {
  let pool = '';
  if (document.getElementById('opt-upper').checked) pool += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (document.getElementById('opt-lower').checked) pool += 'abcdefghijklmnopqrstuvwxyz';
  if (document.getElementById('opt-digit').checked) pool += '0123456789';
  if (document.getElementById('opt-symbol').checked) pool += '!@#$%^&*()-_=+[]{};:,.<>?';
  return pool;
}

async function sha256(str) {
  const buf = new TextEncoder().encode(str);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return new Uint8Array(hash);
}

async function stretch(seed, nBytes) {
  let out = new Uint8Array(0);
  let counter = 0;
  while (out.length < nBytes) {
    const chunk = await sha256(seed + ':' + counter++);
    const merged = new Uint8Array(out.length + chunk.length);
    merged.set(out);
    merged.set(chunk, out.length);
    out = merged;
  }
  return out.slice(0, nBytes);
}

function bytesToPassword(bytes, pool) {
  const limit = 256 - (256 % pool.length);
  let pw = '';
  for (let i = 0; i < bytes.length && pw.length < bytes.length; i++) {
    if (bytes[i] < limit) pw += pool[bytes[i] % pool.length];
  }
  return pw;
}

function currentTick() {
  return Math.floor(Date.now() / 1000 / TICK_SECONDS);
}

async function rotatePassword(forceTick) {
  const pool = buildPool();
  if (!pool.length) {
    document.getElementById('pw').textContent = 'pick a charset';
    return;
  }
  const tick = forceTick !== undefined ? forceTick : currentTick();
  const len = parseInt(document.getElementById('len').value);

  // Seed combines:
  //   - REAL Swift/BAT flux measurement (MJD + rate + error)
  //   - Current display tick (so password rotates visibly)
  //   - User settings
  const fluxPart = liveData
    ? \`\${liveData.mjd}|\${liveData.rate}|\${liveData.error}\`
    : 'no-flux-data';
  const seed = \`CygX-1|\${fluxPart}|tick:\${tick}|len:\${len}|pool:\${pool.length}\`;

  const bytes = await stretch(seed, len * 3);
  const pw = bytesToPassword(bytes, pool).slice(0, len);

  const pwEl = document.getElementById('pw');
  pwEl.textContent = pw;
  pwEl.classList.remove('flash');
  void pwEl.offsetWidth; // restart animation
  pwEl.classList.add('flash');
  setTimeout(() => pwEl.classList.remove('flash'), 500);

  document.getElementById('tick-label').textContent = 'tick ' + tick.toLocaleString();
}

// ============================================================
// Tick loop
// ============================================================
function paint() {
  const now = Date.now() / 1000;
  const tick = Math.floor(now / TICK_SECONDS);
  const progress = (now % TICK_SECONDS) / TICK_SECONDS;

  if (mode === 'stopped') {
    document.getElementById('cd-bar').style.width = '100%';
    document.getElementById('cd-bar').style.background = 'var(--danger)';
    document.getElementById('cd-label').textContent = 'rotation stopped';
    document.getElementById('state-label').textContent = 'stopped · frozen';
    document.getElementById('dot').className = 'dot stopped';
    return;
  }

  document.getElementById('cd-bar').style.background = 'var(--info)';
  document.getElementById('cd-bar').style.width = (progress * 100).toFixed(1) + '%';
  document.getElementById('cd-label').textContent = 'next in ' + (TICK_SECONDS * (1 - progress)).toFixed(1) + 's';
  if (liveData) {
    document.getElementById('state-label').textContent = 'running · live data';
    document.getElementById('dot').className = 'dot live';
  }

  if (tick !== lastTick) {
    lastTick = tick;
    rotatePassword();
  }
}
setInterval(paint, 100);
paint();

// ============================================================
// Wire up controls
// ============================================================
['opt-upper', 'opt-lower', 'opt-digit', 'opt-symbol'].forEach(id => {
  document.getElementById(id).addEventListener('change', () => {
    lastTick = -1;
    if (mode === 'running') paint(); else rotatePassword(currentTick());
  });
});

document.getElementById('len').addEventListener('input', () => {
  document.getElementById('len-out').textContent = document.getElementById('len').value;
  lastTick = -1;
  if (mode === 'running') paint(); else rotatePassword(currentTick());
});

document.getElementById('stop').addEventListener('click', () => {
  mode = 'stopped';
  document.getElementById('stop').style.display = 'none';
  document.getElementById('resume').style.display = '';
  paint();
});

document.getElementById('resume').addEventListener('click', () => {
  mode = 'running';
  lastTick = -1;
  document.getElementById('resume').style.display = 'none';
  document.getElementById('stop').style.display = '';
  paint();
});

document.getElementById('copy').addEventListener('click', () => {
  const pw = document.getElementById('pw').textContent;
  if (!pw || pw === '—' || pw === 'pick a charset') return;
  navigator.clipboard.writeText(pw);
  const btn = document.getElementById('copy');
  const orig = btn.innerHTML;
  btn.innerHTML = '✓ Copied';
  setTimeout(() => btn.innerHTML = orig, 1200);
});

document.getElementById('regen').addEventListener('click', () => {
  lastTick = -1;
  rotatePassword();
});
</script>
</body>
</html>`;

// ============================================================
// Worker entry point
// ============================================================
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    try {
      if (url.pathname === '/' || url.pathname === '/index.html') {
        return new Response(DASHBOARD_HTML, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'public, max-age=300',
          },
        });
      }

      if (url.pathname === '/api/flux') {
        return await handleFlux(request, ctx);
      }

      if (url.pathname === '/api/lightcurve') {
        return await handleLightCurve(request, ctx);
      }

      if (url.pathname === '/api/health') {
        return jsonResponse({ ok: true, ts: new Date().toISOString() });
      }

      return new Response('Not found', { status: 404 });
    } catch (e) {
      return jsonResponse({ error: e.message }, 500);
    }
  },
};
