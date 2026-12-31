# VALIDATION2: duplicate-safe CV, browser resize parity, Kaggle run

## 1. Near-duplicate photos and grouped CV
Method: mean-centred cosine similarity of the cached 576-d features; pairs above the threshold are joined into groups (connected components). `GroupKFold(5)` keeps each group in one fold. Alpha is chosen inside each training fold.
Threshold sweep (centred cosine, 9,912 photos): >0.90: 34 pairs, 68 photos in groups, max group 2. >0.95: 26 pairs. >0.99: 22 pairs. Label correlation inside >0.95 pairs: 0.44. Uncentred cosine is not usable (median 0.62). Only feature similarity was used, not image hashes, so duplicates that differ by crop may be missed.

| CV | RMSE | Baseline RMSE | R2 | Spearman |
|---|---|---|---|---|
| Random KFold (old headline) | 19.052 | 20.592 | 0.1439 | 0.3307 |
| GroupKFold, threshold 0.90 (new headline) | 19.099 | 20.597 | 0.1397 | 0.3240 |
| GroupKFold, stress threshold 0.80 | 19.096 | 20.593 | 0.1400 | 0.3245 |

Result: duplicates barely mattered. R2 drops 0.004. Grouped CV is now the headline in `models/photo_head.json` (`cv`) and `models/metrics.json`; the old number is kept in `cv_random_kfold`. File names and contract keys are unchanged.

Raw output (`notebook/run_output.txt`):
```
DUP GROUPS {'threshold': 0.9, 'n_photos': 9912, 'n_groups': 9878, 'photos_in_dup_groups': 68, 'max_group': 2}
RANDOM KFold
 fold     alpha    rmse  baseline_rmse     r2  spearman
    0 3511.1917 19.4174        21.0247 0.1471    0.3306
    1 3511.1917 18.9723        20.5503 0.1476    0.3538
    2 3511.1917 18.6608        20.0978 0.1375    0.3269
    3 3511.1917 18.8820        20.5726 0.1574    0.3371
    4 3511.1917 19.3192        20.7034 0.1287    0.3064
RANDOM KFold pooled OOF: {"rmse": 19.05242897920921, "baseline_rmse": 20.5919431699085, "r2": 0.1438539087015308, "spearman": 0.3307315499953394}
GROUPED KFold (headline)
 fold     alpha    rmse  baseline_rmse     r2  spearman
    0 3511.1917 18.8541        20.3731 0.1432    0.3137
    1 3511.1917 19.5138        21.1871 0.1496    0.3382
    2 3511.1917 18.9516        20.3814 0.1317    0.3214
    3 3511.1917 19.3958        20.9391 0.1412    0.3314
    4 3511.1917 18.7661        20.0838 0.1269    0.3222
GROUPED KFold (headline) pooled OOF: {"rmse": 19.098655517300983, "baseline_rmse": 20.596957580241142, "r2": 0.13969436746957387, "spearman": 0.3240132439118542}
GROUPED KFold stress (threshold 0.80)
 fold     alpha    rmse  baseline_rmse     r2  spearman
    0 3511.1917 19.4124        21.2426 0.1642    0.3326
    1 3511.1917 18.8926        20.3543 0.1375    0.3216
    2 3511.1917 19.2349        20.4252 0.1130    0.3132
    3 3511.1917 19.5043        20.8643 0.1255    0.3191
    4 3511.1917 18.4138        20.0583 0.1571    0.3387
GROUPED KFold stress (threshold 0.80) pooled OOF: {"rmse": 19.09575448905348, "baseline_rmse": 20.593177848912024, "r2": 0.13995570328864793, "spearman": 0.324513219414534}
ERROR ANALYSIS {
 "oof_pred_std": 7.623900145183319,
 "true_std": 20.59095133915306,
```

## 2. Browser resize parity (real Chrome canvas)
Script: `notebook/canvas_parity.py` (uses `notebook/canvas_dump.py`). Chrome 158.0.8127.110 headless, canvas recipe from CONTRACT.md (`imageSmoothingQuality="high"`, `drawImage(img,0,0,224,224)`, `getImageData`, alpha dropped) vs PIL `resize((224,224), BILINEAR)`. 200 photos picked at random with seed 123 from train. Same ONNX backbone and head on both. Raw output (`models/resize_parity.json`):
```
{
 "chrome": "158.0.8127.110",
 "n": 200,
 "mean_abs_pixel_diff_0_255": 1.3161067708333332,
 "max_abs_feature_diff_max": 0.7890089750289917,
 "feature_diff_median": 0.35989129543304443,
 "score_abs_diff_mean": 0.7341687185684619,
 "score_abs_diff_max": 3.2334552041496565,
 "band_agreement": 0.915,
 "band_flips": 17,
 "band_flips_by_one_step_only": true,
 "pet_check_agreement_at_0.5": 0.98,
 "first_20_band_agreement": 0.95,
 "first_20_feature_diff_max": 0.7404174208641052
}```
Reading: the resize does NOT match to 1e-3. Mean pixel difference is 1.3 of 255. Feature difference up to 0.79 (median 0.36). The ridge score moves 0.73 points on average (max 3.2). Band agreement is 91.5% (17 of 200 flips, every flip is one step). Pet check agrees on 98%. I tried PIL BILINEAR, BICUBIC, LANCZOS, BOX and HAMMING against the canvas pixels on 60 photos: mean pixel diff 1.31, 1.53, 1.95, 1.70, 1.20. No PIL filter reproduces Chrome. The 1e-3 parity in HANDOVER.md covers the ONNX graph only (same input pixels).
Impact: show bands, not scores; do not treat a band flip near a cutoff as meaningful. Fix if wanted: extract features for all 9,912 photos through Chrome canvas and retrain the head on them. Not done, and the Kaggle notebook cannot run Chrome.

## 3. Notebook on Kaggle paths
Kaggle itself was not run (no Kaggle session from here). Simulation: `/tmp/kaggle_sim/input/petfinder-ai-fur-good/{petfinder-pawpularity-score,petfinder-adoption-prediction}` (symlinks to the data), `KAGGLE_ROOT=/tmp/kaggle_sim` (the notebook reads `KAGGLE_ROOT`, default `/kaggle`), working dir `/tmp/kaggle_cwd`. Command:
`KAGGLE_ROOT=/tmp/kaggle_sim .venv/bin/jupyter nbconvert --to notebook --execute --ExecutePreprocessor.timeout=1800 --output out.ipynb furgood.ipynb`
Cold start, no cached features, no repo files. Result: 0 error cells; log line `pawpularity dir: /tmp/kaggle_sim/input/petfinder-ai-fur-good/petfinder-pawpularity-score | adoption dir: .../petfinder-adoption-prediction`; outputs written to `/tmp/kaggle_sim/working/models/`; photo_head.json and case_ranker.json `cv` values are identical to the local run.
The first run failed and exposed a bug: the figures folder was not created when the notebook sits outside the repo. Fixed (`mkdir(parents=True)`).
Not verified on real Kaggle: the notebook needs Internet ON (it downloads the ImageNet MobileNetV3 weights from download.pytorch.org) and `onnx` and `onnxruntime` installed (`pip install onnx onnxruntime`); torch, torchvision, sklearn are preinstalled there.
