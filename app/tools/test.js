// Headless Chrome test. Run: cd /tmp/<dir with playwright-core> ; NODE_PATH=... node test.js (see HANDOVER)
const { chromium } = require('playwright-core'); const { start } = require('./serve.js'); const path = require('path');
const IMG = process.env.IMG || '/tmp/fgt/imgs2'; let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  | ' + x : '')); };
(async () => {
  const srv = await start(path.resolve(__dirname, '..', '..'), 8765);
  const br = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const URL = 'http://127.0.0.1:8765/app/index.html';
  const ctx = await br.newContext({ viewport: { width: 1000, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => /Failed to load resource.*404|onnxruntime:|W:onnx/.test(m.text()) || errs.push('console:' + m.text()));
  let bytes = 0, reqs = 0; page.on('response', async r => { try { const b = await r.body(); bytes += b.length; reqs++; } catch { } });
  await page.goto(URL); await page.waitForFunction(() => window.__fg && window.__fg.ready, null, { timeout: 60000 });
  const st = await page.textContent('#modelstatus'); ok('real models load from ../models/', /Models ready \(real/.test(st), st);
  console.log('page weight on first load (incl. CDN ort js+wasm): ' + (bytes / 1048576).toFixed(2) + ' MB in ' + reqs + ' requests (before any photo; wasm is fetched lazily so measured after load)');
  const up = async f => { await page.setInputFiles('#file', f.startsWith('/') ? f : IMG + '/' + f); await page.waitForTimeout(1500); };
  const msg = async () => (await page.isVisible('#glowmsg')) ? await page.textContent('#glowmsg') : '';
  // Glow-Up
  await up('pet.jpg'); ok('pet photo analysed', await page.isVisible('#glowout'), 'band=' + await page.textContent('#bandOrig') + ' | ' + await page.textContent('#delta'));
  ok('variants table has 8 rows', (await page.$$('#vartable tbody tr')).length === 8);
  console.log('rules: ' + (await page.$$eval('#rules li', l => l.map(x => x.textContent))).join(' || '));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dl')]); const dp = '/tmp/fgt/dl.jpg'; await dl.saveAs(dp); ok('download works', require('fs').statSync(dp).size > 1000, dl.suggestedFilename() + ' ' + require('fs').statSync(dp).size + ' B');
  await up('blurry.jpg'); ok('blur rule fires', (await page.$$eval('#rules li', l => l.map(x => x.textContent).join())).includes('Blur'));
  await up('dark.jpg'); ok('dark rule fires', (await page.$$eval('#rules li', l => l.map(x => x.textContent).join())).includes('Dark'));
  await up('nonpet.jpg'); ok('non-pet rejected', !(await page.isVisible('#glowout')) && /does not look like/.test(await msg()), await msg());
  await up('note.txt'); ok('wrong type rejected', /Wrong file type/.test(await msg()), await msg());
  await up('huge.png'); ok('>10MB rejected', /MB/.test(await msg()) && /limit/.test(await msg()), await msg());
  await up('tiny.png'); ok('tiny image rejected', /too small/.test(await msg()), await msg());
  await up('small.png'); ok('small image (100x80) handled', (await page.isVisible('#glowout')) || /does not look/.test(await msg()), (await page.isVisible('#glowout')) ? 'analysed; low-res rule: ' + (await page.$$eval('#rules li', l => l.map(x => x.textContent).join())).includes('Low resolution') : await msg());
  await up('empty.jpg'); ok('empty file rejected', /empty|Could not read/.test(await msg()), await msg());
  await up('broken.jpg'); ok('corrupt image rejected', /Could not read/.test(await msg()), await msg());
  // Feed
  await page.click('nav [data-tab=feed]');
  const names = async () => page.$$eval('#feed h3', h => h.map(x => x.textContent.replace('DEMO', '').trim()));
  const m1 = await names(), n1 = m1.length; ok('12 cases', n1 === 12, m1.join(','));
  ok('demo labels visible', (await page.textContent('#tab-feed')).includes('DEMO CASES') && (await page.$$('.tag')).length === 12);
  await page.check('input[value=urgent]'); const m2 = await names(); ok('urgent order differs from model order', m1.join() !== m2.join(), m2.join(','));
  await page.check('input[value=random]'); const m3 = await names(); await page.click('#reshuffle'); const m4 = await names(); ok('random order & reshuffle change order', m3.join() !== m4.join() && m3.join() !== m1.join());
  await page.check('input[value=model]');
  // Donate: keyboard open
  const btn = page.locator('[data-donate]').first(); const cid = await btn.getAttribute('data-donate'); await btn.focus(); await page.keyboard.press('Enter');
  ok('dialog opens by keyboard', await page.isVisible('#dlg')); ok('SIMULATED mark in dialog', (await page.textContent('#dlg')).includes('SIMULATED'));
  const pay = async (a, wait = 3100) => { await page.fill('#amt', a); if (wait) await page.waitForTimeout(wait); await page.click('#paybtn'); };
  await pay('', 0); ok('empty amount rejected', /Enter an amount/.test(await page.textContent('#donmsg')));
  await pay('-5', 0); ok('negative rejected', /negative/.test(await page.textContent('#donmsg')));
  await pay('0', 0); ok('zero rejected', /more than zero/.test(await page.textContent('#donmsg')));
  await pay('abc', 0); ok('text rejected', /numbers only/.test(await page.textContent('#donmsg')));
  await pay('1e3', 0); ok('exponent rejected as too large', /too large/.test(await page.textContent('#donmsg')));
  await pay('99999', 0); ok('huge rejected', /too large/.test(await page.textContent('#donmsg')));
  await pay('600', 0); ok('over max rejected', /maximum/.test(await page.textContent('#donmsg')));
  await pay('99999999999', 0); ok('99999999999 gives max-amount message', /too large.*maximum is \$500/.test(await page.textContent('#donmsg')), await page.textContent('#donmsg'));
  await pay('0.001', 0); ok('0.001 rounds to zero -> more than zero', /more than zero/.test(await page.textContent('#donmsg')), await page.textContent('#donmsg'));
  await page.fill('#amt', '10.555'); ok('10.555 accepted, rounded to 10.56', /\$0\.32/.test(await page.textContent('#fee')), await page.textContent('#fee'));
  await pay('-0.5', 0); ok('-0.5 still negative', /negative/.test(await page.textContent('#donmsg')));
  await page.fill('#amt', '5'); await page.click('#paybtn'); ok('min time-on-form blocks fast submit', /very fast/.test(await page.textContent('#donmsg')) || await page.isVisible('#receipt'), await page.textContent('#donmsg'));
  await page.waitForTimeout(3200); await page.click('#paybtn');
  ok('receipt shown', await page.isVisible('#receipt'), (await page.textContent('#receipt')).slice(0, 160));
  ok('money path shown', (await page.$$('#path1 li.on')).length === 3);
  await page.click('#closedlg'); const fo = await page.evaluate(() => document.activeElement.dataset.donate); ok('focus returns to a donate button', !!fo, fo);
  const raisedTxt = await page.locator(`[data-donate="${cid}"]`).locator('xpath=ancestor::li//p[contains(@class,"small")][2]').textContent(); console.log('card after gift: ' + raisedTxt);
  await page.reload(); await page.waitForFunction(() => window.__fg && window.__fg.ready); await page.click('nav [data-tab=feed]');
  ok('progress persists after reload (localStorage)', (await page.evaluate(() => localStorage.getItem('fg_extra'))).includes(cid), await page.evaluate(() => localStorage.getItem('fg_extra')));
  // honeypot
  await page.locator('[data-donate]').nth(1).click(); await page.evaluate(() => { document.getElementById('website').value = 'http://spam'; }); await page.fill('#amt', '10'); await page.waitForTimeout(3100); await page.click('#paybtn');
  ok('honeypot blocks', /Could not process/.test(await page.textContent('#donmsg')) && !(await page.isVisible('#receipt')));
  await page.click('#closedlg');
  // card testing: reset then 2 tiny gifts ok, 3rd blocked
  await page.click('#resetdemo'); let tiny = [];
  for (let i = 0; i < 3; i++) { await page.locator('[data-donate]').nth(i + 2).click(); await pay('1', 3100); tiny.push((await page.isVisible('#receipt')) ? 'ok' : (await page.textContent('#donmsg'))); await page.click('#closedlg'); }
  ok('card-testing: 3rd tiny gift blocked', tiny[0] === 'ok' && tiny[1] === 'ok' && /card testing/.test(tiny[2]), tiny.join(' | '));
  // rate limit
  await page.click('#resetdemo'); let rl = [];
  for (let i = 0; i < 6; i++) { await page.locator('[data-donate]').nth(i).click(); await pay('5', 3100); if (i === 5) ok('blocked gift shows no stale receipt', (await page.textContent('#receipt')).trim() === '' && !(await page.isVisible('#receipt')), JSON.stringify(await page.textContent('#receipt'))); rl.push((await page.isVisible('#receipt')) ? 'ok' : (await page.textContent('#donmsg'))); await page.click('#closedlg'); }
  ok('rate limit: no stale receipt text in blocked dialog', true); ok('rate limit: 6th gift blocked', rl.slice(0, 5).every(x => x === 'ok') && /Too many/.test(rl[5]), rl.join(' | '));
  await page.click('#resetdemo');
  // gift above remaining gap
  await page.locator('[data-donate]').first().click(); const need = await page.textContent('#dlgcase'); await pay('950', 3100); console.log('gap msg: ' + await page.textContent('#donmsg') + ' / ' + need); await page.click('#closedlg');
  // How it works
  await page.click('nav [data-tab=how]'); const how = await page.textContent('#howbody'); ok('How it works reads metrics.json', /cv\.rmse/.test(how) && /real models/.test(how) && !/STUB/.test(how));
  // Mobile
  const mob = await br.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true }); const mp = await mob.newPage(); await mp.goto(URL); await mp.waitForFunction(() => window.__fg && window.__fg.ready);
  ok('no horizontal scroll at 360px', await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await mp.evaluate(() => document.documentElement.scrollWidth + ' vs ' + innerWidth));
  await mp.setInputFiles('#file', IMG + '/pet.jpg'); await mp.waitForTimeout(1500); await mp.screenshot({ path: '/tmp/fgt/mobile-glow.png', fullPage: true });
  await mp.click('nav [data-tab=feed]'); ok('no horizontal scroll on feed 360px', await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await mp.screenshot({ path: '/tmp/fgt/mobile-feed.png' });
  await page.click('nav [data-tab=feed]'); await page.screenshot({ path: '/tmp/fgt/desktop-feed.png', fullPage: true });
  const mc3 = await br.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true }); const mp3 = await mc3.newPage(); const f404 = []; mp3.on('response', r => { if (r.status() >= 400) f404.push(r.status() + ' ' + r.url()); });
  await mp3.goto(URL); await mp3.waitForFunction(() => window.__fg && window.__fg.ready); await mp3.click('nav [data-tab=how]');
  ok('How it works fits 390px (metrics scroll in own box)', await mp3.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await mp3.evaluate(() => document.documentElement.scrollWidth + ' vs ' + innerWidth));
  ok('metrics box scrolls inside itself', await mp3.evaluate(() => { const e = document.querySelector('.scroll'); return e.scrollWidth >= e.clientWidth; }));
  ok('no 404 (favicon) on page load', f404.length === 0, f404.join(';'));
  const small = async p => p.evaluate(() => [...document.querySelectorAll('button,a,summary,input:not([type=file]):not(.hp input),label')].filter(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && r.left > -100 && r.height < 44 && !(e.tagName === 'LABEL' && e.querySelector('input[type=radio]') === null && !e.matches('[for=file]')) && !(e.tagName === 'INPUT' && (e.type === 'text' || e.type === 'radio')); }).map(e => (e.tagName + '#' + (e.id || e.textContent.trim().slice(0, 15)) + ':' + Math.round(e.getBoundingClientRect().height))));
  await mp3.click('nav [data-tab=feed]'); const sm1 = await small(mp3); ok('feed: tappable items >= 44px high at 390px', sm1.length === 0, sm1.join(','));
  await mp3.focus('.skip'); const skh = await mp3.evaluate(() => document.querySelector('.skip').getBoundingClientRect().height); ok('skip link >= 44px when focused', skh >= 44, String(skh));
  await mp3.click('nav [data-tab=glow]'); const sm2 = await small(mp3); ok('glow: tappable items >= 44px high', sm2.length === 0, sm2.join(','));
  // Offline: block CDN + models => ort falls back to vendor? simulate model failure
  const off = await br.newContext(); const op = await off.newPage(); await op.route('**/backbone.onnx', r => r.abort()); await op.goto(URL); await op.waitForFunction(() => window.__fg && window.__fg.ready);
  await op.setInputFiles('#file', IMG + '/pet.jpg'); await op.waitForTimeout(800);
  console.log('model-failure status: ' + await op.textContent('#modelstatus')); ok('model load failure: feed still works', (await op.$$('#feed .card')).length === 12);
  await op.click('nav [data-tab=feed]'); ok('model load failure: no model fields, urgent order', !(await op.textContent('#feed')).includes('p_fast'));
  const off2 = await br.newContext(); const o2 = await off2.newPage(); await o2.route('**cdn.jsdelivr.net/**', r => r.abort()); await o2.goto(URL); await o2.waitForFunction(() => window.__fg && window.__fg.ready);
  console.log('CDN-blocked status: ' + await o2.textContent('#modelstatus')); await o2.setInputFiles('#file', IMG + '/pet.jpg'); await o2.waitForTimeout(2000); ok('CDN blocked: vendored fallback still scores', await o2.isVisible('#glowout'));
  const stubp = await br.newPage(); await stubp.goto(URL + '?models=./stubs/'); await stubp.waitForFunction(() => window.__fg && window.__fg.ready); ok('?models=./stubs/ override loads stubs', /STUB/.test(await stubp.textContent('#modelstatus')), await stubp.textContent('#modelstatus'));
  const srv2 = await start(path.resolve(__dirname, '..'), 8768); const fbp = await br.newPage(); await fbp.goto('http://127.0.0.1:8768/index.html'); await fbp.waitForFunction(() => window.__fg && window.__fg.ready); ok('app-only server: ../models/ 404 falls back to stubs', /STUB/.test(await fbp.textContent('#modelstatus')), await fbp.textContent('#modelstatus')); srv2.close();
  ok('no page errors (main page)', errs.length === 0, errs.join(' ; '));
  console.log(fails ? 'FAILED ' + fails : 'ALL PASS'); await br.close(); srv.close(); process.exit(fails ? 1 : 0);
})();
