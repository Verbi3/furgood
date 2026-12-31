# DEPLOY

- Repo: https://github.com/Verbi3/furgood (public)
- Live: https://verbi3.github.io/furgood/app/ (GitHub Pages, branch main, path /)
- Commit: df5a9aaf79c51bf2a411d4a5410f8bfe6d31da72 (code; ab8142e adds this file) (first commit 00a0588 lacked app/data/cases.json because .gitignore had `data/`; fixed to `/data/`)
- Pushed from a fresh dir (`/Users/vaniabao/.kiro/crew/scratch/18f45b10/furgood-deploy`, own `git init`). `git remote -v` checked before push: origin https://github.com/Verbi3/furgood.git only.

## What was pushed (55 files, ~21 MB)
`app/` (all files incl. stubs, vendor fallback, tests, screenshots), `models/` (copied at deploy time), `CONTRACT.md`, `notebook/` (code, ipynb, handover, figs, run output), `index.html` (redirect to app/), `README.md`, `.gitignore`.
NOT pushed: `furgood/data/`, `.venv/`, `*.npz`, `review/`, any competition photo or CSV (none exist in the app; test photos live in /tmp and are from Wikimedia Commons).

## Models snapshot
Live `models/metrics.json` md5 = local md5 = 97f6d856d951f260dc2d389265336363. The notebook chat may change `photo_head.json` / `metrics.json`. To redeploy: re-copy `furgood/models/` into the deploy dir, commit, push (Pages rebuilds in ~1 min), and compare md5.
```
cd $KIROCREW_SCRATCH/furgood-deploy && rsync -a --delete /Users/vaniabao/.kiro/crew/workspace/furgood/models/ models/ && git add models && git commit -m "Update models" && git push
```

## curl output (live)
```
GET /furgood/ -> 200 159B
GET /furgood/app/ -> 200 4980B
GET /furgood/app/app.js -> 200 22458B
GET /furgood/app/data/cases.json -> 200 4776B
GET /furgood/models/backbone.onnx -> 200 10181055B
GET /furgood/models/photo_head.json -> 200 12514B
GET /furgood/models/case_ranker.json -> 200 1132B
GET /furgood/models/metrics.json -> 200 4706B
GET /furgood/CONTRACT.md -> 200 2131B
```

## Live browser test (headless Chrome, real pet photo uploaded to the live page)
```
status: Models ready (real, 1695 ms).
analysed: true | mid band | "Crop 55%" scores higher than your original by 16.78 model units. A hint from a weak model, not a promise.
cases: 12 first: Olive DEMO
errors: []
```
(First attempt found app/data/cases.json = 404 from the .gitignore bug; fixed and rerun.)

## Local test output (real models)
See `test-output.txt` (full, ALL PASS), `probe-output.txt` (pet mass on 15 real pets and 13 non-pets, threshold table), `live-test-output.txt`. Excerpt:
```
PASS real models load from ../models/  | Models ready (real, 451 ms).
page weight on first load (incl. CDN ort js+wasm): 20.34 MB in 10 requests (before any photo; wasm is fetched lazily so measured after load)
PASS non-pet rejected  | This does not look like a cat or dog (pet confidence 0%, needs 10%). Try a clearer photo of the pet.
PASS ?models=./stubs/ override loads stubs  | Models ready (STUB placeholders, 452 ms).
PASS app-only server: ../models/ 404 falls back to stubs  | Models ready (STUB placeholders, 406 ms).
ALL PASS
nonpets nonpet-tower2.jpg 0.000
thr 0.1: pets accepted 14/15, non-pets accepted 0/13
thr 0.15: pets accepted 14/15, non-pets accepted 0/13
thr 0.2: pets accepted 14/15, non-pets accepted 0/13
thr 0.25: pets accepted 12/15, non-pets accepted 0/13
thr 0.3: pets accepted 12/15, non-pets accepted 0/13
thr 0.4: pets accepted 12/15, non-pets accepted 0/13
thr 0.5: pets accepted 11/15, non-pets accepted 0/13
```
Threshold choice (0.10) is explained in `HANDOVER.md`.
