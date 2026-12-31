# HANDOVER: notebook + models (STATUS: DONE, real data)

## Files
- Notebook: `/Users/vaniabao/.kiro/crew/workspace/furgood/notebook/furgood.ipynb` (built from `furgood.py` by `build_ipynb.py`). Reads `/kaggle/input/petfinder-ai-fur-good/...`, then `/kaggle/input/...`, then local `furgood/data/`.
- Raw run output (CV, error analysis, parity): `notebook/run_output.txt`. Plots: `notebook/figs/photo_error.png`, `notebook/figs/case_calibration.png`.
- Contract: `furgood/CONTRACT.md`.
- Models in `furgood/models/`: `backbone.onnx` (10.18 MB, opset 17), `photo_head.json`, `case_ranker.json`, `metrics.json`, `parity.json`.
- Rerun: `cd furgood && .venv/bin/python notebook/furgood.py` (about 2 min on CPU; features cached in `data/feats.npz`).
- Data: from the `petfinder-ai-fur-good` starter zip (deleted after unzip). `furgood/data/` and `.venv/` are in `.gitignore`. Do not publish raw data.

## Photo head (Pawpularity, 9,912 photos, frozen MobileNetV3-Small 576-d + ridge, 5-fold CV, alpha chosen inside each train fold)
| | RMSE | R2 | Spearman |
|---|---|---|---|
| Model (pooled out-of-fold) | 19.05 | 0.144 | 0.331 |
| Baseline: mean | 20.59 | 0 | n/a |

RMSE gain over the mean: 7.5%. Per-fold RMSE 18.66 to 19.42; R2 0.129 to 0.157.
Error analysis: predictions are narrow (std 7.6 vs true 20.6). Mean true score by predicted band: low 30.9, mid 36.6, high 46.6. Band matches true tertile 44.5% of the time (chance 33%). Worst slices: true-high tertile RMSE 26.3, true-low 18.4, true-mid 7.4. Photos scoring exactly 100 (2.9%) get mean prediction 48.6. Bands: tertile cutoffs of out-of-fold scores (`low_max`, `high_min` in `photo_head.json`).

## Case ranker (Adoption Prediction, 14,993 rows, fast = AdoptionSpeed <= 2, fast rate 0.503, stratified 5-fold)
| | AUC | Brier |
|---|---|---|
| Logistic regression | 0.614 | 0.2406 |
| Rule: younger = faster (age_months) | 0.606 | n/a |
| Majority class | 0.500 | 0.2499 |

Per-fold AUC 0.597 to 0.635. AUC by type: dog 0.596, cat 0.614. Max calibration gap across 10 quantile bins: 0.060 (`figs/case_calibration.png`). Mean predicted p_fast: fast 0.52, slow 0.48 (weak separation). Largest coefficients (standardized): sterilized -0.28, quantity -0.16, type +0.14. Note: sterilized=1 lowers p_fast in this data; do not read this as cause.
Feed priority = need x (1 - p_fast). It is a ranking heuristic, not a funding chance.

## Parity check (raw)
20 real competition photos, onnxruntime 1.32.0 vs torch 2.16.0: max abs diff features 2.09e-05, logits 1.06e-04, tolerance 1e-3, pass = true.

## Cat/dog check
ImageNet pet mass (classes 151-268 and 281-285) on 300 real photos: 87.7% pass at 0.5; 5th percentile 0.21. 12% of real pet photos would be rejected at 0.5. Alternative: threshold 0.25 (app's call; not tested against real non-pet photos). 20 noise images: 0% pass at 0.5.

## Synthetic
Vet cases and any outcome for them in the app. Noise images used as non-pet test. (The old fake-data stubs were removed.)

## Known weaknesses
- Photo model is weak (R2 0.14); never show a 0-100 score. Use bands and deltas on the same photo.
- Near-duplicates checked: grouped CV R2 0.140 vs random 0.144 (headline is now grouped). See VALIDATION2.md.
- Case ranker AUC 0.61 beats the age rule by only 0.008. Labels are from 2018 Malaysian listings; fee in MYR.
- Non-pet check is untested on real non-pet photos; 12% false rejects at 0.5.
- Real Chrome canvas vs PIL resize: band agreement 91.5% (200 photos), feature diff up to 0.79. See VALIDATION2.md.
- Safari and Firefox not tested.
