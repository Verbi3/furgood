'use strict';
const $ = (s, r = document) => r.querySelector(s);
const CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/';
const MAX_BYTES = 10 * 1024 * 1024, MIN_SIDE = 64, WORK = 1280;
const PET_THRESHOLD = 0.10; // app choice, see HANDOVER: 13 real non-pets max 0.019; 0.5 rejects 12% of real pets.
const MIN_FORM_MS = 3000, RATE_MAX = 5, RATE_WIN = 10 * 60e3, TINY = 2, TINY_MAX = 3, MIN_AMT = 1, MAX_AMT = 500;
const LOAD_TIMEOUT_MS = window.FG_LOAD_TIMEOUT_MS || 90000; // window override is for tests
let loading = true, pendingFile = null, resolveLoad; const loadDone = new Promise(r => { resolveLoad = r; });
const M = { loaded: 0, total: 0, base: null, stub: false, session: null, head: null, ranker: null, metrics: null, bytes: 0, loadMs: 0, err: null };

/* ---------- storage (falls back to memory if localStorage is blocked) ---------- */
const mem = {};
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return k in mem ? mem[k] : d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { mem[k] = v; } }
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + n.toFixed(2);

/* ---------- model loading: one base path, whole set or fallback ---------- */
async function fetchSet(base) {
  const j = async f => { const r = await fetch(base + f); if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); };
  const [head, ranker, metrics] = await Promise.all([j('photo_head.json'), j('case_ranker.json'), j('metrics.json')]);
  const r = await fetch(base + 'backbone.onnx'); if (!r.ok) throw new Error('backbone.onnx ' + r.status);
  M.total = +r.headers.get('content-length') || 0; M.loaded = 0; const parts = [], rd = r.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); M.loaded += value.length; progress(); }
  const buf = new Uint8Array(M.loaded); { let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; } }
  if (!Array.isArray(head.weights) || head.weights.length !== 576 || !head.bands) throw new Error('photo_head.json shape');
  if (!Array.isArray(ranker.features) || typeof ranker.intercept !== 'number') throw new Error('case_ranker.json shape');
  return { head, ranker, metrics, buf };
}
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
async function ensureOrt() {
  let wasm = CDN;
  if (typeof ort === 'undefined') { await loadScript('vendor/ort.min.js'); wasm = 'vendor/'; }
  ort.env.wasm.wasmPaths = wasm; ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;
}
async function loadModels() {
  const t0 = performance.now();
  const q = new URLSearchParams(location.search).get('models');
  const bases = [q || window.MODEL_BASE || '../models/', './stubs/'];
  let set = null, lastErr;
  for (const b of bases) {
    try { set = await fetchSet(b); M.base = b; break; } catch (e) { lastErr = e; }
  }
  if (!set) throw lastErr;
  Object.assign(M, { head: set.head, ranker: set.ranker, metrics: set.metrics, bytes: set.buf.length });
  M.stub = !!(set.head.stub || set.ranker.stub || set.metrics.stub);
  try {
    await ensureOrt();
    M.session = await ort.InferenceSession.create(set.buf, { executionProviders: ['wasm'] });
  } catch (e) { M.err = 'Photo model failed to load: ' + e.message; }
  M.loadMs = Math.round(performance.now() - t0);
}

/* ---------- photo scoring ---------- */
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
function toTensor(canvas) { // CONTRACT: whole image squashed to 224x224 (no crop), bilinear, then mean/std
  const c = document.createElement('canvas'); c.width = c.height = 224;
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high';
  x.drawImage(canvas, 0, 0, 224, 224);
  const d = x.getImageData(0, 0, 224, 224).data, f = new Float32Array(3 * 224 * 224);
  for (let i = 0; i < 224 * 224; i++) for (let k = 0; k < 3; k++) f[k * 224 * 224 + i] = (d[i * 4 + k] / 255 - MEAN[k]) / STD[k];
  return new ort.Tensor('float32', f, [1, 3, 224, 224]);
}
function petMass(logits) {
  let mx = -Infinity; for (const v of logits) if (v > mx) mx = v;
  let z = 0, p = 0; for (let i = 0; i < logits.length; i++) { const e = Math.exp(logits[i] - mx); z += e; if ((i >= 151 && i <= 268) || (i >= 281 && i <= 285)) p += e; }
  return p / z;
}
async function score(canvas) {
  const out = await M.session.run({ input: toTensor(canvas) });
  const f = out.features.data, w = M.head.weights; let s = M.head.bias;
  for (let i = 0; i < 576; i++) s += w[i] * f[i];
  return { s, pet: petMass(out.logits.data) };
}
const band = s => s <= M.head.bands.low_max ? 'low' : s >= M.head.bands.high_min ? 'high' : 'mid';
function cloneCanvas(src, crop = 1, bright = 1) {
  const c = document.createElement('canvas'), w = Math.round(src.width * crop), h = Math.round(src.height * crop);
  c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, w, h);
  if (bright !== 1) { const im = x.getImageData(0, 0, w, h), d = im.data; for (let i = 0; i < d.length; i += 4) { d[i] = Math.min(255, d[i] * bright); d[i + 1] = Math.min(255, d[i + 1] * bright); d[i + 2] = Math.min(255, d[i + 2] * bright); } x.putImageData(im, 0, 0); }
  return c;
}
function pixelStats(canvas) {
  const c = document.createElement('canvas'); const r = 256 / Math.max(canvas.width, canvas.height); c.width = Math.max(8, Math.round(canvas.width * r)); c.height = Math.max(8, Math.round(canvas.height * r));
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(canvas, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height, g = new Float32Array(W * H); let sum = 0;
  for (let i = 0; i < W * H; i++) { g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; sum += g[i]; }
  let ls = 0, lq = 0, n = 0;
  for (let y = 1; y < H - 1; y++) for (let xx = 1; xx < W - 1; xx++) { const i = y * W + xx, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - W] - g[i + W]; ls += l; lq += l * l; n++; }
  return { mean: sum / (W * H), lapVar: lq / n - (ls / n) ** 2 };
}
const VARIANTS = [
  { name: 'Original', crop: 1, bright: 1 }, { name: 'Crop 85%', crop: .85, bright: 1 }, { name: 'Crop 70%', crop: .7, bright: 1 }, { name: 'Crop 55%', crop: .55, bright: 1 },
  { name: 'Brightness -15%', crop: 1, bright: .85 }, { name: 'Brightness +15%', crop: 1, bright: 1.15 }, { name: 'Brightness +30%', crop: 1, bright: 1.3 }, { name: 'Crop 70% + brightness +15%', crop: .7, bright: 1.15 }
];
function decode(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode')); };
    img.src = url;
  });
}
function showMsg(el, text, ok) { el.hidden = !text; el.textContent = text || ''; el.classList.toggle('ok', !!ok); }
function progressText() { const pct = M.total ? ' (' + Math.min(99, Math.floor(M.loaded / M.total * 100)) + '%)' : M.loaded ? ' (' + (M.loaded / 1048576).toFixed(1) + ' MB)' : ''; return 'Model still loading' + pct + '… Your photo will be analysed as soon as it is ready.'; }
function progress() { if (loading) { $('#modelstatus').textContent = 'Loading models' + (M.total ? ' ' + Math.min(99, Math.floor(M.loaded / M.total * 100)) + '%' : '') + '…'; if (pendingFile) showMsg($('#glowmsg'), progressText(), true); } }
let best = null;
async function onFile(file) {
  const msg = $('#glowmsg'); $('#glowout').hidden = true; best = null; showMsg(msg, '');
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return showMsg(msg, 'Wrong file type. Please choose a JPEG, PNG or WebP photo.');
  if (file.size > MAX_BYTES) return showMsg(msg, `That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 10 MB.`);
  if (file.size === 0) return showMsg(msg, 'That file is empty.');
  if (!M.session && loading) { // queue the photo; the latest one wins
    const f = file; pendingFile = f; showMsg(msg, progressText(), true);
    await Promise.race([loadDone, new Promise(r => setTimeout(r, LOAD_TIMEOUT_MS))]);
    if (pendingFile !== f) return; pendingFile = null;
    if (loading) { M.err = M.err || 'Model load timed out after 90 s.'; }
    else if (M.session) return onFile(f);
  }
  if (!M.session) return showMsg(msg, M.err || 'The photo model is not available (offline or failed to load). The Vet cases tab still works. Reload to retry.');
  let img; try { img = await decode(file); } catch { return showMsg(msg, 'Could not read that image. It may be damaged or an unsupported format (for example HEIC).'); }
  const iw = img.naturalWidth, ih = img.naturalHeight;
  if (Math.min(iw, ih) < MIN_SIDE) return showMsg(msg, `The image is too small (${iw}x${ih}). Use one at least ${MIN_SIDE}px on the short side, ideally 224px or more.`);
  showMsg(msg, 'Analysing…', true);
  const r = Math.min(1, WORK / Math.max(iw, ih)), base = document.createElement('canvas');
  base.width = Math.round(iw * r); base.height = Math.round(ih * r); base.getContext('2d').drawImage(img, 0, 0, base.width, base.height);
  try {
    const thr = M.metrics.pet_threshold ?? PET_THRESHOLD, res = [];
    for (const v of VARIANTS) { const c = cloneCanvas(base, v.crop, v.bright); const sc = await score(c); res.push({ ...v, canvas: c, ...sc }); }
    const o = res[0];
    if (o.pet < thr) return showMsg(msg, `This does not look like a cat or dog (pet confidence ${(o.pet * 100).toFixed(0)}%, needs ${(thr * 100).toFixed(0)}%). Try a clearer photo of the pet.`);
    const margin = Math.max(0.02, (M.head.bands.high_min - M.head.bands.low_max) * 0.1);
    best = res.reduce((a, b) => b.s > a.s ? b : a, o);
    const improved = best !== o && best.s - o.s > margin;
    if (!improved) best = o;
    for (const [id, v] of [['cOrig', o], ['cBest', best]]) { const cv = $('#' + id); cv.width = v.canvas.width; cv.height = v.canvas.height; cv.getContext('2d').drawImage(v.canvas, 0, 0); }
    $('#bandOrig').textContent = band(o.s) + ' band';
    $('#bestcap').innerHTML = improved ? `Suggested: <strong>${esc(best.name)}</strong> → <strong>${band(best.s)} band</strong>` : 'No variant beat your photo';
    $('#delta').textContent = improved ? `"${best.name}" scores higher than your original by ${(best.s - o.s).toFixed(2)} model units. A hint from a weak model, not a promise.` : 'Your photo already scored best of the crop and brightness variants we tried.';
    const st = pixelStats(base), rules = [];
    if (st.lapVar < 40) rules.push(`Blur: the photo looks soft (sharpness ${st.lapVar.toFixed(0)}, below 40). Hold still or tap to focus.`);
    if (st.mean < 70) rules.push(`Dark: average brightness is ${st.mean.toFixed(0)} of 255 (below 70). Use daylight or a window.`);
    if (st.mean > 205) rules.push(`Too bright: average brightness is ${st.mean.toFixed(0)} of 255 (above 205). Move out of direct sun.`);
    const z = res[3].pet - o.pet; if (z > 0.15) rules.push(`Small subject: the pet is recognised ${(z * 100).toFixed(0)} points more when zoomed in. Move closer or crop.`);
    if (Math.min(iw, ih) < 224) rules.push(`Low resolution: ${iw}x${ih}. The model sees 224x224, so small photos lose detail.`);
    if (!rules.length) rules.push('No blur, darkness or small-subject problems found by the simple rules.');
    $('#rules').innerHTML = rules.map(t => `<li>${esc(t)}</li>`).join('');
    $('#vartable tbody').innerHTML = res.map(v => `<tr><td>${esc(v.name)}</td><td>${band(v.s)}</td><td>${v === o ? '0 (reference)' : (v.s - o.s >= 0 ? '+' : '') + (v.s - o.s).toFixed(2)}</td></tr>`).join('');
    $('#glowout').hidden = false; showMsg(msg, '');
    if (M.stub) showMsg(msg, 'Note: stub models are loaded, so bands and deltas are placeholders.', true);
  } catch (e) { showMsg(msg, 'Analysis failed: ' + e.message); }
}
$('#file').addEventListener('change', e => { onFile(e.target.files[0]); });
$('#dl').addEventListener('click', () => {
  if (!best) return;
  best.canvas.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'improved-pet-photo.jpg'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }, 'image/jpeg', 0.92);
});

/* ---------- vet cases ---------- */
let CASES = [], seed = 1;
const raisedExtra = () => store.get('fg_extra', {});
const raised = c => c.raised + (raisedExtra()[c.id] || 0);
function need(c) { const gap = Math.max(0, c.goal - raised(c)); if (gap === 0) return 0; return 0.5 * Math.min(1, gap / 1000) + 0.5 * (1 - Math.min(c.days_left, 30) / 30); }
function pFast(c) { let z = M.ranker.intercept; for (const f of M.ranker.features) z += f.coef * (((+c[f.name]) - f.mean) / f.std); return 1 / (1 + Math.exp(-z)); }
function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function order(mode) {
  const L = CASES.map(c => ({ c, need: need(c), pf: M.ranker ? pFast(c) : 0 }));
  if (mode === 'random') { const r = rng(seed); for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; } return L; }
  if (mode === 'urgent' || !M.ranker) return L.sort((a, b) => b.need - a.need);
  return L.sort((a, b) => b.need * (1 - b.pf) - a.need * (1 - a.pf));
}
const HELP = { model: 'Priority = need × (1 − p_fast). p_fast is a model\'s guess that a pet like this is adopted quickly (from real adoption data); need comes from the unfunded bill and days left. A ranking heuristic, not a funding forecast.', urgent: 'Need only: biggest unfunded gap and fewest days left first. No model.', random: 'Shuffled. The baseline to beat.' };
function renderFeed() {
  const mode = document.querySelector('input[name=order]:checked').value;
  $('#orderhelp').textContent = HELP[mode] + (M.ranker ? '' : ' (Model unavailable: using most-urgent order.)');
  $('#reshuffle').hidden = mode !== 'random';
  $('#feed').innerHTML = order(mode).map(({ c, need: n, pf }) => {
    const r = raised(c), pct = Math.min(100, Math.round(r / c.goal * 100)), done = r >= c.goal;
    return `<li class="card"><img src="${esc(c.photo)}" alt="Generated cartoon ${c.type === 2 ? 'cat' : 'dog'} named ${esc(c.name)}" loading="lazy" width="200" height="150">
<h3>${esc(c.name)} <span class="tag">DEMO</span></h3><p class="small">${esc(c.story)}<br>${esc(c.shelter)} · ${c.days_left} days left</p>
<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${c.goal}" aria-valuenow="${r}" aria-label="Raised for ${esc(c.name)}"><div style="width:${pct}%"></div></div>
<p class="small"><strong>${money(r)}</strong> of ${money(c.goal)} (${pct}%)</p>
<p class="small">need ${n.toFixed(2)}${M.ranker ? ` · p_fast ${pf.toFixed(2)} · priority ${(n * (1 - pf)).toFixed(2)}` : ''}</p>
<button class="btn" data-donate="${esc(c.id)}" ${done ? 'disabled' : ''}>${done ? 'Fully funded (demo)' : 'Donate (simulated)'}</button></li>`;
  }).join('');
}
document.querySelectorAll('input[name=order]').forEach(r => r.addEventListener('change', renderFeed));
$('#reshuffle').addEventListener('click', () => { seed = (seed * 7919 + 13) | 0; renderFeed(); });
$('#resetdemo').addEventListener('click', () => { store.set('fg_extra', {}); store.set('fg_receipts', []); store.set('fg_gifts', []); renderFeed(); renderReceipts(); });
$('#feed').addEventListener('click', e => { const b = e.target.closest('[data-donate]'); if (b) openDonate(b.dataset.donate, b); });
function renderReceipts() {
  const rs = store.get('fg_receipts', []);
  $('#receipts').innerHTML = rs.length ? rs.map(r => `<li>${esc(r.id)}: ${money(r.amount)} to ${esc(r.name)} (SIMULATED), ${esc(r.status)}</li>`).join('') : '<li>None yet.</li>';
}

/* ---------- donate (simulated) + abuse guard ---------- */
const STEPS = ['Donor', 'Payment processor (simulated)', 'Held payout', 'Verified shelter, after vet-invoice check'];
function drawPath(el, upto) { el.innerHTML = STEPS.map((s, i) => `<li class="${i <= upto ? 'on' : ''}">${i < STEPS.length - 1 ? s + ' →' : s}</li>`).join(''); }
let cur = null, openedAt = 0, opener = null;
function fees(a) { const plat = a * 0.03, proc = a * 0.029 + 0.30; return { plat, proc, net: Math.max(0, a - plat - proc) }; }
function parseAmt(s) {
  s = String(s).trim().replace(/^\$/, '');
  if (s === '') return { err: 'Enter an amount.' };
  if (/^-/.test(s)) return { err: 'The amount cannot be negative.' };
  if (/^\d*\.?\d+e\+?\d+$/i.test(s)) return { err: `That amount is too large. The demo maximum is ${money(MAX_AMT)}.` };
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return { err: 'Use numbers only, like 15 or 15.50.' };
  const v = Math.round(parseFloat(s) * 100) / 100; // extra decimals are rounded to cents
  if (!isFinite(v) || v > MAX_AMT) return { err: `That amount is too large. The demo maximum is ${money(MAX_AMT)}.` };
  if (v === 0) return { err: 'The amount must be more than zero.' };
  if (v < MIN_AMT) return { err: `The minimum gift is ${money(MIN_AMT)}.` };
  return { v };
}
function openDonate(id, btn) {
  cur = CASES.find(c => c.id === id); opener = btn; openedAt = Date.now();
  $('#dlgcase').innerHTML = `Gift for <strong>${esc(cur.name)}</strong> (demo case). Still needed: ${money(Math.max(0, cur.goal - raised(cur)))}.`;
  $('.amts').innerHTML = [5, 10, 25, 50].map(a => `<button type="button" aria-pressed="false" data-a="${a}">$${a}</button>`).join('');
  $('#amt').value = ''; $('#donor').value = ''; $('#website').value = ''; showMsg($('#donmsg'), ''); $('#receipt').hidden = true; $('#receipt').innerHTML = ''; $('#paybtn').hidden = false; $('#fee').textContent = '';
  drawPath($('#path1'), -1); $('#dlg').showModal(); $('#amt').focus();
}
$('.amts').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; $('#amt').value = b.dataset.a; syncAmt(); });
$('#amt').addEventListener('input', syncAmt);
function syncAmt() {
  document.querySelectorAll('.amts button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.a === $('#amt').value.trim())));
  const p = parseAmt($('#amt').value); if (p.v) { const f = fees(p.v); $('#fee').textContent = `Illustrative fees: platform 3% ${money(f.plat)} + processor 2.9% + $0.30 ${money(f.proc)}. Reaches the shelter after checks: ${money(f.net)}.`; } else $('#fee').textContent = '';
}
$('#closedlg').addEventListener('click', () => $('#dlg').close());
$('#dlg').addEventListener('close', () => { renderFeed(); renderReceipts(); const b = opener && document.querySelector(`[data-donate="${opener.dataset.donate}"]`); (b || $('#feed button:not([disabled])'))?.focus(); });
function guard(a) {
  const now = Date.now(), gifts = store.get('fg_gifts', []).filter(g => now - g.t < RATE_WIN);
  if ($('#website').value) return 'Could not process this gift.'; // honeypot: bots fill hidden fields; give no hint
  if (now - openedAt < MIN_FORM_MS) return 'That was very fast. Please wait a few seconds and try again.';
  if (gifts.length >= RATE_MAX) return `Too many gifts from this browser (${RATE_MAX} per 10 minutes). Please try again later.`;
  if (a < TINY && gifts.filter(g => g.a < TINY).length + 1 >= TINY_MAX) return 'Several tiny gifts in a row look like card testing, so this one is blocked. Please try again later.';
  return null;
}
$('#donform').addEventListener('submit', e => {
  e.preventDefault(); const msg = $('#donmsg'); showMsg(msg, '');
  if (!cur || !$('#receipt').hidden) return;
  $('#receipt').innerHTML = '';
  const p = parseAmt($('#amt').value); if (p.err) { showMsg(msg, p.err); $('#amt').focus(); return; }
  const gap = cur.goal - raised(cur); if (p.v > gap + 1e-9) { showMsg(msg, `Only ${money(gap)} is still needed for ${cur.name}. Enter that or less.`); return; }
  const g = guard(p.v); if (g) { showMsg(msg, g); return; }
  const t = Date.now(), gifts = store.get('fg_gifts', []).filter(x => t - x.t < RATE_WIN); gifts.push({ t, a: p.v }); store.set('fg_gifts', gifts);
  const ex = raisedExtra(); ex[cur.id] = Math.round(((ex[cur.id] || 0) + p.v) * 100) / 100; store.set('fg_extra', ex);
  const rec = { id: 'SIM-' + t.toString(36).toUpperCase(), amount: p.v, name: cur.name, donor: $('#donor').value.trim().slice(0, 40), status: 'payout held until vet invoice is verified', at: new Date(t).toISOString() };
  const rs = store.get('fg_receipts', []); rs.unshift(rec); store.set('fg_receipts', rs.slice(0, 50));
  const f = fees(p.v); drawPath($('#path1'), 2);
  $('#receipt').hidden = false; $('#paybtn').hidden = true;
  $('#receipt').innerHTML = `<div class="msg ok" role="status"><strong>SIMULATED receipt ${esc(rec.id)}</strong><br>${money(p.v)} for ${esc(cur.name)}${rec.donor ? ' from ' + esc(rec.donor) : ''}<br>Platform fee ${money(f.plat)}, processor fee ${money(f.proc)}, to shelter ${money(f.net)}.<br>Status: ${esc(rec.status)}. No money moved.</div>`;
  $('#closedlg').focus();
});

/* ---------- how it works ---------- */
function flat(o, p = '') { return Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) ? flat(v, p + k + '.') : [[p + k, Array.isArray(v) ? `[${v.length} values]` : v]]); }
function renderHow() {
  const rows = M.metrics ? flat(M.metrics).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('') : '';
  $('#howbody').innerHTML = `<ul>
<li><strong>Photo band.</strong> A small image network (MobileNetV3-Small, runs in your browser) turns the photo into 576 numbers. A linear head gives a score, shown only as low / mid / high. The signal is weak: it beats a plain average only a little (see numbers below). Compare variants of one photo; do not compare two different pets.</li>
<li><strong>Non-pet check.</strong> The same network's ImageNet output: dog classes 151-268 and cat classes 281-285 must carry at least ${(PET_THRESHOLD * 100).toFixed(0)}% of the probability.</li>
<li><strong>Case ranking.</strong> p_fast comes from a logistic regression trained on real adoption-speed labels (AdoptionSpeed ≤ 2). The vet cases and their bills are invented. We never show a "% funded" number.</li>
<li><strong>No server.</strong> Static files; nothing you upload leaves your browser. Hosting cost is near zero; the only running cost is the payment fee (a share of each gift).</li></ul>
<h3>Loaded models</h3><p class="small">Source: <code>${esc(M.base)}</code> ${M.stub ? '<strong>(STUB models: placeholder numbers)</strong>' : '(real models)'} · backbone ${(M.bytes / 1048576).toFixed(2)} MB · load ${M.loadMs} ms${M.err ? ' · ' + esc(M.err) : ''}</p>
<h3>metrics.json</h3><div class="scroll" tabindex="0" role="region" aria-label="metrics.json values, scrollable"><table><tbody>${rows}</tbody></table></div>`;
}

/* ---------- tabs ---------- */
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
  for (const t of ['glow', 'feed', 'how']) $('#tab-' + t).hidden = t !== b.dataset.tab;
}));

/* ---------- start ---------- */
(async () => {
  drawPath($('#path0'), 3);
  try { CASES = (await (await fetch('data/cases.json')).json()).cases; } catch (e) { $('#feed').innerHTML = '<li class="msg">Could not load demo cases.</li>'; }
  try { await loadModels(); } catch (e) { M.err = 'Models failed to load (' + e.message + '). Offline? Glow-Up is disabled; the case list uses most-urgent order.'; }
  loading = false; resolveLoad();
  $('#modelstatus').textContent = M.err ? M.err : `Models ready (${M.stub ? 'STUB placeholders' : 'real'}, ${M.loadMs} ms).`;
  renderFeed(); renderReceipts(); renderHow();
  window.__fg = { M, ready: true, probe: async f => { const i = await decode(f), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return (await score(c)).pet; } }; // test hook
})();
