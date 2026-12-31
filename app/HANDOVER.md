# Glow-Up + Vet Bill Rescue: web app handover

Static site. No server code, no build step. Loads the real models from `../models/` (stubs in `stubs/` are only a fallback; the UI says STUB when they load).

## Run it
```
cd furgood/app && node tools/serve.js ..   # serves furgood/ at http://127.0.0.1:8765/app/
```
Any static server rooted at `furgood/` works. If rooted at `app/`, `../models/` 404s and the app uses `./stubs/`.

- Model path: `?models=<url-prefix>` > `window.MODEL_BASE` > `../models/`. If any of the 4 files is missing or has the wrong shape, the whole set falls back to `./stubs/` (no mixing real and stub files). Status line and "How it works" say STUB or real.
- Real models: put `backbone.onnx`, `photo_head.json`, `case_ranker.json`, `metrics.json` in `furgood/models/`. A stub file sets `"stub": true`; real files must not.
- Test: `npm i playwright-core` somewhere, then `NODE_PATH=<that>/node_modules node tools/test.js` (needs Google Chrome at the macOS path, and test images in `/tmp/fgt/imgs`, see "Test images"). Raw output: `test-output.txt` (42 PASS, ALL PASS).
- Regenerate stubs/cases: `tools/make_stubs.py` (needs onnx, numpy), `tools/make_cases.py`.

## Features
1. **Glow-Up** (`#tab-glow`): upload, ONNX backbone in browser (onnxruntime-web 1.17.3 from jsDelivr, wasm 1 thread, local `vendor/` fallback if CDN is blocked). Score `s = bias + w.features`, shown only as low/mid/high band. Tries 8 variants (crops 85/70/55%, brightness -15/+15/+30%, crop+bright). Shows best as a delta in model units ("scores higher than your original by 0.60"). A variant must beat the original by max(0.02, 10% of band width) or "No variant beat your photo". Rules (explainable): blur (Laplacian variance < 40), dark (mean < 70), too bright (> 205), small subject (pet mass rises > 15 points when zoomed to 55%), low resolution (< 224px). Non-pet: pet mass (classes 151-268, 281-285) < `metrics.pet_threshold` (default 0.5) is rejected. Download best variant as JPEG.
2. **Vet Bill Rescue feed**: 12 synthetic cases in `data/cases.json` (labeled DEMO everywhere), generated cartoon SVG pets (`img/`, no real or competition photos). Order toggle: Model priority / Most urgent first / Random (+ Reshuffle). `p_fast = sigmoid(intercept + sum(coef*(x-mean)/std))`, `need = 0.5*min(1,gap/$1000) + 0.5*(1 - min(days_left,30)/30)` (0 when fully funded), `priority = need*(1-p_fast)`. No "% funded" is shown. Progress bars.
3. **Donate**: SIMULATED dialog, $5/10/25/50 or custom ($1-$500, strict 2-decimal parse), receipt, localStorage progress (`fg_extra`, `fg_receipts`, `fg_gifts`), "Reset demo data". Money path: donor -> payment processor (simulated) -> held payout -> verified shelter after vet-invoice check. Illustrative fees: platform 3% + processor 2.9% + $0.30.
4. **Abuse guard (rules only)**: honeypot field, min 3 s on form, 5 gifts / 10 min per browser, card-testing (3rd gift under $2 in 10 min blocked). **All of this is client-side and trivially bypassed. Real limits must be server-side** (per-IP/card rate limits, CAPTCHA or proof of work, payout holds, invoice verification). Said in the UI too.
5. **How it works**: prose + every key of `metrics.json` flattened into a table + loaded model source, size, load time.

## Edge cases tested (raw output in `test-output.txt`)
wrong file type, 16.5 MB file, empty file, corrupt JPEG, 32x32 image, 100x80 image (analysed, low-res rule), non-pet, blurry, dark; empty / negative / zero / text / `1e3` / 99999 / 600 amounts; too-fast submit; honeypot; card testing; rate limit; localStorage persistence after reload; keyboard open of dialog and focus return; 360px phone width (no horizontal scroll, screenshots in `screenshots/`); backbone fetch failure (feed still works in urgent order, Glow-Up disabled with message); CDN blocked (vendored ort fallback works). No page errors. Excerpt:
```
PASS non-pet rejected  | This does not look like a cat or dog (pet confidence 1%, needs 50%). ...
PASS >10MB rejected  | That file is 16.5 MB. The limit is 10 MB.
PASS card-testing: 3rd tiny gift blocked  | ok | ok | Several tiny gifts in a row ...
PASS rate limit: 6th gift blocked  | ok | ok | ok | ok | ok | Too many gifts from this browser (5 per 10 minutes). ...
```
Not tested: Safari/Firefox, real touch devices, screen reader, offline via service worker (none exists; page needs the CDN or `vendor/`), gift larger than remaining gap (max $500 hit first in the test; code path exists).

## Page weight (no server)
- Real model: backbone.onnx 10.18 MB. Round 2 measured first load: 20.34 MB uncompressed (10.2 model + 10.5 wasm + app).
- Own files: index.html 4.9 KB, app.js 22 KB (8.7 KB gzip), style.css 3.3 KB, cases.json + 12 SVGs ~56 KB.
- onnxruntime-web from CDN: ort.min.js 0.54 MB + ort-wasm-simd.wasm 10.5 MB (before compression). Measured first load, uncompressed bodies: **10.65 MB, 13 requests**.
- Model files: stub backbone 25 KB. The real one must stay <= 20 MB per CONTRACT; add its size to the above.
- `vendor/` (11 MB) is an offline fallback copy. Delete it to shrink the repo (and the app then needs the CDN). Hosting: static, $0.

## Stubbed or simulated
- **Stub models** (`stubs/`): `backbone.onnx` is a tiny graph (mean RGB -> random projection; logits favour warm images as "dog" class 207 and blue as non-pet). Right shapes/names, **meaningless scores**. `photo_head.json`, `case_ranker.json` and `metrics.json` have placeholder numbers (metrics invented, `stub: true`).
- Vet cases, bills, shelters, outcomes: synthetic. Payments, payout, shelter verification, invoice check: simulated.
- Pet images are generated cartoons.

## Real-model changes (round 2)
- Preprocessing now follows CONTRACT.md: the whole image is squashed to 224x224 (no crop), canvas bilinear, `imageSmoothingQuality=high`. EXIF orientation is applied by the browser's image decode.
- **Cat/dog threshold = 0.10** (`PET_THRESHOLD` in `app.js`). Why: 13 real license-free non-pet photos (landscapes, bridges, towers, apples, buildings, an astrolabe, a flag, a sculpture) all scored <= 0.019 pet mass; 15 real pet photos scored 0.049 to 1.0 (`probe-output.txt`). 0.5 rejected 4 of 15 pets here (12% on the notebook's 300 competition photos); 0.10 rejects 1 of 15 (a cat with a lizard, 0.049) and accepts 0 non-pets. The gap is 5x. Small sample (28 photos), and non-pets are easy ones; a dog on a sofa or a cartoon may behave differently. Override with `pet_threshold` in `metrics.json`.
- Photo deltas are in raw head-score units (the score is on a Pawpularity-like scale, band cutoffs from `photo_head.json`). A shown delta such as +15 is not "15 points of appeal": the head is weak (R2 0.14) and a crop changes the input a lot. The UI says "hint from a weak model".
- Test photos (not in the repo): 15 pets, 13 non-pets from Wikimedia Commons, licenses CC0 / CC BY / CC BY-SA / public domain, list in `real-photo-attribution.tsv`. No competition photos anywhere in this repo.
- Browser/Python parity of resizing is the notebook chat's (`models/resize_parity.json`: band agreement 91.5%).

## Notes
- ORT wasm runs with 1 thread, so no COOP/COEP headers are needed (works on GitHub Pages).
- Earlier I ran `pip install onnx numpy pillow` once with the KiroCrew app's bundled Python by mistake. Harmless; `pip uninstall onnx ml_dtypes` there to remove.

## Test images
Generated with Pillow into `/tmp/fgt/imgs` (pet.jpg, blurry.jpg, dark.jpg, nonpet.jpg, tiny.png, small.png, huge.png 16 MB noise, note.txt, empty.jpg, broken.jpg). Stub-specific: a warm-colored blob counts as a pet.
