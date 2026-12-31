// Slow-load test: backbone.onnx is streamed slowly. Usage: NODE_PATH=... node tools/test-slow.js
const { chromium } = require('playwright-core'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..'), IMG = process.env.IMG || '/tmp/fgt/imgs2'; let fails = 0, MODE = 'slow';
const ok = (n, c, x = '') => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  | ' + x : '')); };
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const srv = http.createServer((q, o) => {
  const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(ROOT, u.replace(/\/$/, '/index.html'));
  fs.readFile(f, async (e, d) => {
    if (e) { o.writeHead(404); return o.end(); }
    if (u === '/models/backbone.onnx' && MODE !== 'fast') {
      o.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': d.length });
      const n = 10, sz = Math.ceil(d.length / n);
      for (let i = 0; i < n; i++) { o.write(d.subarray(i * sz, (i + 1) * sz)); await new Promise(r => setTimeout(r, MODE === 'hang' ? 60000 : 600)); if (MODE === 'hang') break; }
      return o.end();
    }
    o.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); o.end(d);
  });
});
(async () => {
  await new Promise(r => srv.listen(8771, '127.0.0.1', r));
  const br = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const URL = 'http://127.0.0.1:8771/app/index.html', txt = (p, s) => p.textContent(s);
  // A: valid photo during slow load -> queued, progress shown, analysed after load
  let p = await (await br.newContext()).newPage(); await p.goto(URL); await p.waitForTimeout(1200);
  await p.setInputFiles('#file', IMG + '/pet.jpg'); await p.waitForTimeout(500);
  const m1 = await txt(p, '#glowmsg'); await p.waitForTimeout(1500); const m2 = await txt(p, '#glowmsg');
  console.log('during load msg1: ' + m1 + '\nduring load msg2: ' + m2 + '\nstatus: ' + await txt(p, '#modelstatus'));
  ok('A: shows still loading, not failure', /still loading/.test(m1) && !/not available|Reload/.test(m1 + m2));
  ok('A: progress percent shown and grows', /\((\d+)%\)/.test(m1) && +m2.match(/\((\d+)%\)/)?.[1] > +m1.match(/\((\d+)%\)/)[1], m1.match(/\((\d+)%\)/)?.[1] + ' -> ' + m2.match(/\((\d+)%\)/)?.[1]);
  await p.waitForSelector('#glowout:not([hidden])', { timeout: 40000 }).catch(() => { });
  ok('A: photo analysed automatically after load', await p.isVisible('#glowout'), await txt(p, '#bandOrig'));
  // B: corrupt file during load -> after load says could not read
  p = await (await br.newContext()).newPage(); await p.goto(URL); await p.waitForTimeout(1000); await p.setInputFiles('#file', IMG + '/broken.jpg');
  ok('B: corrupt file also queued', /still loading/.test(await txt(p, '#glowmsg'))); await p.waitForFunction(() => /Could not read/.test(document.getElementById('glowmsg').textContent), null, { timeout: 40000 }).catch(() => { });
  ok('B: then "Could not read that image"', /Could not read/.test(await txt(p, '#glowmsg')), await txt(p, '#glowmsg'));
  // C: latest of two queued photos wins
  p = await (await br.newContext()).newPage(); await p.goto(URL); await p.waitForTimeout(800); await p.setInputFiles('#file', IMG + '/nonpet.jpg'); await p.waitForTimeout(300); await p.setInputFiles('#file', IMG + '/pet.jpg');
  await p.waitForSelector('#glowout:not([hidden])', { timeout: 40000 }).catch(() => { }); ok('C: second photo wins (pet analysed, no non-pet message)', await p.isVisible('#glowout') && !/does not look/.test(await txt(p, '#glowmsg')));
  // D: real load error -> failure text
  MODE = 'fast'; p = await (await br.newContext()).newPage(); await p.route('**/backbone.onnx', async r => { await new Promise(x => setTimeout(x, 1500)); r.abort(); });
  await p.goto(URL); await p.waitForTimeout(300); await p.setInputFiles('#file', IMG + '/pet.jpg'); ok('D: queued first', /still loading/.test(await txt(p, '#glowmsg')));
  await p.waitForFunction(() => /failed to load/i.test(document.getElementById('glowmsg').textContent), null, { timeout: 20000 }).catch(() => { });
  ok('D: real error shows failure text', /failed to load/i.test(await txt(p, '#glowmsg')), await txt(p, '#glowmsg'));
  // E: timeout (hung download, 3 s timeout via test override)
  MODE = 'hang'; const c5 = await br.newContext(); await c5.addInitScript(() => { window.FG_LOAD_TIMEOUT_MS = 3000; }); p = await c5.newPage(); await p.goto(URL); await p.waitForTimeout(500);
  await p.setInputFiles('#file', IMG + '/pet.jpg'); await p.waitForFunction(() => /timed out/i.test(document.getElementById('glowmsg').textContent), null, { timeout: 15000 }).catch(() => { });
  ok('E: timeout shows failure text', /timed out/i.test(await txt(p, '#glowmsg')), await txt(p, '#glowmsg'));
  // F: normal fast load still works
  MODE = 'fast'; p = await (await br.newContext()).newPage(); await p.goto(URL); await p.waitForFunction(() => window.__fg && window.__fg.ready); await p.setInputFiles('#file', IMG + '/pet.jpg'); await p.waitForSelector('#glowout:not([hidden])', { timeout: 15000 }).catch(() => { });
  ok('F: fast load, photo analysed', await p.isVisible('#glowout'));
  console.log(fails ? 'FAILED ' + fails : 'ALL PASS'); await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
