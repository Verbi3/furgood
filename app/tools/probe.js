// Pet-mass probe on real license-free photos. Usage: node tools/probe.js <dir with pets/ and nonpets/>
const { chromium } = require('playwright-core'); const { start } = require('./serve.js'); const path = require('path'), fs = require('fs');
const D = process.argv[2] || '/tmp/fgt/real';
(async () => {
  const srv = await start(path.resolve(__dirname, '..', '..'), 8767);
  const br = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }); const p = await br.newPage();
  await p.goto('http://127.0.0.1:8767/app/index.html'); await p.waitForFunction(() => window.__fg && window.__fg.ready, null, { timeout: 60000 });
  console.log(await p.textContent('#modelstatus'));
  const res = { pets: [], nonpets: [] };
  for (const k of ['pets', 'nonpets']) for (const f of fs.readdirSync(path.join(D, k)).sort()) {
    const b = fs.readFileSync(path.join(D, k, f)).toString('base64');
    const m = await p.evaluate(async b => { const bin = Uint8Array.from(atob(b), c => c.charCodeAt(0)); return window.__fg.probe(new File([bin], 'x.jpg', { type: 'image/jpeg' })); }, b);
    res[k].push([f, m]); console.log(k, f, m.toFixed(3));
  }
  for (const t of [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5]) console.log(`thr ${t}: pets accepted ${res.pets.filter(x => x[1] >= t).length}/${res.pets.length}, non-pets accepted ${res.nonpets.filter(x => x[1] >= t).length}/${res.nonpets.length}`);
  await br.close(); srv.close();
})();
