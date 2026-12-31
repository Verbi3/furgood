# %% [markdown]
# # Glow-Up + Vet Bill Rescue: models
# Two small, honest models. (1) Photo head: frozen MobileNetV3-Small features + ridge on Pawpularity.
# (2) Case ranker: logistic regression on real AdoptionSpeed labels. Vet cases in the app are SYNTHETIC.
# Reads `/kaggle/input/...` first, then local `furgood/data/`. Set `SMOKE=1` to run on fake data (code test only).

# %%
import os, json, time, warnings
from pathlib import Path
import numpy as np, pandas as pd
warnings.filterwarnings("ignore")
SMOKE = os.environ.get("SMOKE") == "1"
KAGGLE = Path(os.environ.get("KAGGLE_ROOT", "/kaggle"))  # KAGGLE_ROOT only for local simulation
ON_KAGGLE = (KAGGLE / "input").exists()
ROOT = KAGGLE / "working" if ON_KAGGLE else Path(__file__).resolve().parent.parent if "__file__" in globals() else Path.cwd().parent
OUT = (Path("/tmp/furgood_smoke_out") if SMOKE else ROOT / "models"); OUT.mkdir(exist_ok=True, parents=True)
SEED = 42
rng = np.random.default_rng(SEED)

def find(name_candidates):
    bases = [KAGGLE / "input/petfinder-ai-fur-good", KAGGLE / "input", ROOT / "data"]
    if SMOKE: bases = [Path(os.environ.get("SMOKE_DIR", "/tmp/furgood_smoke"))]
    for b in bases:
        for n in name_candidates:
            if (b / n).exists(): return b / n
    return None
PAW = find(["petfinder-pawpularity-score", "pawpularity"])
ADO = find(["petfinder-adoption-prediction", "adoption"])
print("pawpularity dir:", PAW, "| adoption dir:", ADO, "| smoke:", SMOKE)

# %% [markdown]
# ## 1. Backbone: export to ONNX (opset 17) and check parity with torch

# %%
import torch, torch.nn as nn, torchvision
from PIL import Image
torch.manual_seed(SEED); torch.set_num_threads(2)
MEAN = np.array([0.485, 0.456, 0.406], np.float32); STD = np.array([0.229, 0.224, 0.225], np.float32)

class Backbone(nn.Module):
    def __init__(self):
        super().__init__()
        w = None if SMOKE_NOWEIGHTS else torchvision.models.MobileNet_V3_Small_Weights.IMAGENET1K_V1
        m = torchvision.models.mobilenet_v3_small(weights=w).eval()
        self.features, self.avgpool, self.classifier = m.features, m.avgpool, m.classifier
    def forward(self, x):
        f = torch.flatten(self.avgpool(self.features(x)), 1)   # [N,576]
        return f, self.classifier(f)                            # [N,1000]
SMOKE_NOWEIGHTS = os.environ.get("NOWEIGHTS") == "1"
net = Backbone().eval()

def prep(img):
    a = np.asarray(img.convert("RGB").resize((224, 224), Image.BILINEAR), np.float32) / 255.0
    return ((a - MEAN) / STD).transpose(2, 0, 1)[None].astype(np.float32)

onnx_path = OUT / "backbone.onnx"
torch.onnx.export(net, torch.zeros(1, 3, 224, 224), str(onnx_path), opset_version=17, dynamo=False,
                  input_names=["input"], output_names=["features", "logits"])
print("backbone.onnx MB:", round(onnx_path.stat().st_size / 1e6, 2))
assert onnx_path.stat().st_size <= 20e6

# %%
import onnxruntime as ort
sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
def onnx_run(x): return sess.run(["features", "logits"], {"input": x})

def parity_images(n=20):
    """Use real competition photos if present, else seeded synthetic images (stated in the report)."""
    paths = sorted((PAW / "train").glob("*.jpg"))[:n] if PAW and (PAW / "train").exists() else []
    if len(paths) >= n: return [Image.open(p) for p in paths], ("smoke fake photos" if SMOKE else "competition photos")
    r = np.random.default_rng(0); imgs = []
    for i in range(n):
        h, w = int(r.integers(120, 600)), int(r.integers(120, 600))
        base = r.integers(0, 255, (h // 8 + 1, w // 8 + 1, 3)).astype(np.uint8)
        imgs.append(Image.fromarray(base).resize((w, h), Image.BICUBIC))
    return imgs, "synthetic smooth-noise images"
imgs, kind = parity_images()
md_f = md_l = 0.0
for im in imgs:
    x = prep(im)
    with torch.no_grad(): tf, tl = [t.numpy() for t in net(torch.from_numpy(x))]
    of, ol = onnx_run(x)
    md_f = max(md_f, float(np.abs(tf - of).max())); md_l = max(md_l, float(np.abs(tl - ol).max()))
parity = {"n_images": len(imgs), "image_kind": kind, "max_abs_diff_features": md_f, "max_abs_diff_logits": md_l,
          "tolerance": 1e-3, "pass": bool(max(md_f, md_l) <= 1e-3), "onnxruntime": ort.__version__, "torch": torch.__version__}
print("PARITY", json.dumps(parity, indent=1)); assert parity["pass"]
(OUT / "parity.json").write_text(json.dumps(parity, indent=1))

# %% [markdown]
# ## 2. Photo head: features -> ridge on Pawpularity (5-fold CV)

# %%
from sklearn.linear_model import RidgeCV, Ridge
from sklearn.model_selection import KFold
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import mean_squared_error, r2_score
from scipy.stats import spearmanr
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
NB = (Path("/tmp/furgood_smoke_out") if SMOKE else ROOT / "notebook"); (NB / "figs").mkdir(exist_ok=True, parents=True)
metrics = {"parity": parity}
photo_report = None
CACHE = (Path("/tmp/furgood_smoke_out/feats.npz") if SMOKE else ROOT / "data" / "feats.npz")

def extract(ids, folder):
    F, L = [], []   # batch size 1: the shipped graph has a fixed [1,3,224,224] input
    for j in ids:
        f, l = onnx_run(prep(Image.open(folder / f"{j}.jpg"))); F.append(f); L.append(l)
    return np.concatenate(F), np.concatenate(L)

if PAW is not None and (PAW / "train.csv").exists():
    df = pd.read_csv(PAW / "train.csv"); ids = df["Id"].tolist(); y = df["Pawpularity"].values.astype(float)
    if CACHE.exists(): F = np.load(CACHE)["F"]
    else:
        t = time.time(); F, _ = extract(ids, PAW / "train"); CACHE.parent.mkdir(exist_ok=True, parents=True)
        np.savez_compressed(CACHE, F=F); print("feature extraction s:", round(time.time() - t))
    ALPHAS = np.logspace(-1, 4, 12)
    # near-duplicate groups: connected components of pairs with mean-centred cosine > DUP_T on the cached features
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    from sklearn.model_selection import GroupKFold
    def dup_groups(F, t):
        X = F - F.mean(0); X /= np.linalg.norm(X, axis=1, keepdims=True); S = X @ X.T; np.fill_diagonal(S, 0)
        r, c = np.where(S > t)
        return connected_components(coo_matrix((np.ones(len(r)), (r, c)), shape=S.shape), directed=False)[1]
    DUP_T = 0.90
    groups = dup_groups(F, DUP_T); gs = np.bincount(groups)
    dup_info = {"threshold": DUP_T, "n_photos": len(y), "n_groups": int(len(gs)), "photos_in_dup_groups": int((gs[groups] > 1).sum()), "max_group": int(gs.max())}
    print("DUP GROUPS", dup_info)
    def run_cv(splitter, label):
        oof = np.zeros(len(y)); base = np.zeros(len(y)); rows = []
        for k, (tr, te) in enumerate(splitter):
            sc = StandardScaler().fit(F[tr]); m = RidgeCV(alphas=ALPHAS).fit(sc.transform(F[tr]), y[tr])  # alpha picked inside train fold only
            oof[te] = m.predict(sc.transform(F[te])); base[te] = y[tr].mean()
            rows.append(dict(fold=k, alpha=float(m.alpha_), rmse=mean_squared_error(y[te], oof[te]) ** .5,
                             baseline_rmse=mean_squared_error(y[te], base[te]) ** .5, r2=r2_score(y[te], oof[te]),
                             spearman=spearmanr(y[te], oof[te])[0]))
        print(label); print(pd.DataFrame(rows).round(4).to_string(index=False))
        c = dict(rmse=float(mean_squared_error(y, oof) ** .5), baseline_rmse=float(mean_squared_error(y, base) ** .5),
                 r2=float(r2_score(y, oof)), spearman=float(spearmanr(y, oof)[0]))
        print(label, "pooled OOF:", json.dumps(c)); return oof, base, rows, c
    _, _, _, cv_random = run_cv(KFold(5, shuffle=True, random_state=SEED).split(F), "RANDOM KFold")
    oof, base, fold_rows, cv = run_cv(GroupKFold(5).split(F, y, groups), "GROUPED KFold (headline)")
    g8 = dup_groups(F, 0.80); _, _, _, cv_g8 = run_cv(GroupKFold(5).split(F, y, g8), "GROUPED KFold stress (threshold 0.80)")
    cv["cv_random_kfold"] = cv_random  # extra key, ignored by the app
    cv["grouping"] = dup_info
    cv_head = {k: cv[k] for k in ("rmse", "baseline_rmse", "r2", "spearman")}
    # error analysis
    ea = {}
    ea["oof_pred_std"] = float(oof.std()); ea["true_std"] = float(y.std())
    ea["slope_true_on_pred"] = float(np.polyfit(oof, y, 1)[0])  # >1 means predictions are shrunk to the mean
    q = pd.qcut(y, 3, labels=["true_low", "true_mid", "true_high"], duplicates="drop")
    ea["rmse_by_true_tertile"] = {str(g): float(mean_squared_error(y[q == g], oof[q == g]) ** .5) for g in q.categories}
    ea["mean_pred_by_true_tertile"] = {str(g): float(oof[q == g].mean()) for g in q.categories}
    ea["frac_true_100"] = float((y == 100).mean()); ea["mean_pred_when_true_100"] = float(oof[y == 100].mean()) if (y == 100).any() else None
    lo, hi = np.quantile(oof, [1 / 3, 2 / 3]); pb = np.digitize(oof, [lo, hi])
    ea["mean_true_by_pred_band"] = {n: float(y[pb == i].mean()) for i, n in enumerate(["low", "mid", "high"])}
    ea["band_accuracy_vs_true_tertile"] = float((pb == np.digitize(y, np.quantile(y, [1 / 3, 2 / 3]))).mean())
    print("ERROR ANALYSIS", json.dumps(ea, indent=1))
    fig, ax = plt.subplots(1, 2, figsize=(9, 3.6))
    ax[0].hist2d(oof, y, bins=30, cmap="Blues"); ax[0].plot([y.min(), y.max()], [y.min(), y.max()], "r--", lw=1)
    ax[0].set_xlabel("out-of-fold prediction"); ax[0].set_ylabel("true Pawpularity"); ax[0].set_title("Shrinkage to the mean")
    ax[1].bar(["low", "mid", "high"], [ea["mean_true_by_pred_band"][b] for b in ["low", "mid", "high"]]); ax[1].axhline(y.mean(), color="k", ls=":")
    ax[1].set_title("Mean true score by predicted band"); plt.tight_layout(); plt.savefig(NB / "figs/photo_error.png", dpi=110); plt.close()
    # final fit on all data, fold scaler into weights so the app only needs w.x + b on raw features
    sc = StandardScaler().fit(F); m = RidgeCV(alphas=ALPHAS).fit(sc.transform(F), y)
    w = m.coef_ / sc.scale_; b = float(m.intercept_ - (m.coef_ * sc.mean_ / sc.scale_).sum())
    s_all = F @ w + b; lo, hi = np.quantile(oof, [1 / 3, 2 / 3])   # tertiles of out-of-fold scores = honest cutoffs
    json.dump({"weights": [float(v) for v in w], "bias": b, "bands": {"low_max": float(lo), "high_min": float(hi)}, "cv": cv_head, "cv_random_kfold": cv_random, "cv_note": "headline = GroupKFold over near-duplicate groups"},
              open(OUT / "photo_head.json", "w"))
    assert np.allclose(s_all, m.predict(sc.transform(F)), atol=1e-3)
    # cat/dog check from logits on a sample
    ns = min(300, len(ids)); _, Ls = extract(ids[:ns], PAW / "train")
    P = torch.softmax(torch.from_numpy(Ls), 1).numpy(); pet = P[:, 151:269].sum(1) + P[:, 281:286].sum(1)
    pet_stats = {"n": ns, "pet_mass_min": float(pet.min()), "pet_mass_p05": float(np.quantile(pet, .05)), "frac_pet_ge_0.5": float((pet >= .5).mean())}
    # non-pet stand-ins: smooth noise images (not real photos of objects; weak test, said so in HANDOVER)
    nonpet = [Image.fromarray((np.random.default_rng(i).random((8, 8, 3)) * 255).astype(np.uint8)).resize((300, 300)) for i in range(20)]
    Ln = np.concatenate([onnx_run(prep(im))[1] for im in nonpet]); Pn = torch.softmax(torch.from_numpy(Ln), 1).numpy()
    pet_stats["noise_images_frac_pet_ge_0.5"] = float(((Pn[:, 151:269].sum(1) + Pn[:, 281:286].sum(1)) >= .5).mean())
    print("PET CHECK", pet_stats); photo_report = dict(cv=cv_head, cv_random_kfold=cv_random, cv_grouped_stress_0_80=cv_g8, dup_groups=dup_info, folds=fold_rows, error_analysis=ea, pet_check=pet_stats, alpha_final=float(m.alpha_))
else:
    print("!! Pawpularity data not found: photo head NOT trained. Needs train.csv + train/*.jpg.")
metrics["photo_head"] = photo_report

# %% [markdown]
# ## 3. Case ranker: logistic regression on real AdoptionSpeed labels
# Target `fast = AdoptionSpeed <= 2`. Real labels; the *vet cases* shown in the app are synthetic.

# %%
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.metrics import roc_auc_score, brier_score_loss
from sklearn.calibration import calibration_curve
FEATS = ["age_months", "type", "health", "vaccinated", "sterilized", "fee", "photo_amt", "desc_len", "quantity"]
case_report = None
if ADO is not None and (ADO / "train" / "train.csv").exists() or (ADO is not None and (ADO / "train.csv").exists()):
    p = ADO / "train" / "train.csv" if (ADO / "train" / "train.csv").exists() else ADO / "train.csv"
    d = pd.read_csv(p)
    X = pd.DataFrame({"age_months": d.Age, "type": d.Type, "health": d.Health, "vaccinated": (d.Vaccinated == 1).astype(int),
                      "sterilized": (d.Sterilized == 1).astype(int), "fee": d.Fee, "photo_amt": d.PhotoAmt,
                      "desc_len": d.Description.fillna("").str.len(), "quantity": d.Quantity})[FEATS].astype(float)
    yb = (d.AdoptionSpeed <= 2).astype(int).values; print("rows", len(d), "fast rate", yb.mean().round(3))
    oofp = np.zeros(len(yb)); rule = -X["age_months"].values  # single-feature rule: younger = faster
    maj = np.zeros(len(yb)); rows = []
    for k, (tr, te) in enumerate(StratifiedKFold(5, shuffle=True, random_state=SEED).split(X, yb)):
        sc = StandardScaler().fit(X.iloc[tr]); lr = LogisticRegression(max_iter=1000).fit(sc.transform(X.iloc[tr]), yb[tr])
        oofp[te] = lr.predict_proba(sc.transform(X.iloc[te]))[:, 1]; maj[te] = yb[tr].mean()
        rows.append(dict(fold=k, auc=roc_auc_score(yb[te], oofp[te]), rule_auc=roc_auc_score(yb[te], rule[te]),
                         brier=brier_score_loss(yb[te], oofp[te]), majority_brier=brier_score_loss(yb[te], maj[te])))
    fr = pd.DataFrame(rows); print(fr.round(4).to_string(index=False))
    cv2 = dict(auc=float(roc_auc_score(yb, oofp)), baseline_auc=float(roc_auc_score(yb, rule)), brier=float(brier_score_loss(yb, oofp)))
    extra = dict(majority_class_auc=0.5, majority_brier=float(brier_score_loss(yb, maj)), fast_rate=float(yb.mean()),
                 auc_by_type={t: float(roc_auc_score(yb[X.type == t], oofp[X.type == t])) for t in (1.0, 2.0)})
    print("CASE CV (pooled OOF):", json.dumps(cv2), json.dumps(extra))
    fp, mp = calibration_curve(yb, oofp, n_bins=10, strategy="quantile")
    fig, ax = plt.subplots(figsize=(4, 4)); ax.plot(mp, fp, "o-"); ax.plot([0, 1], [0, 1], "k:"); ax.set_xlabel("predicted p_fast"); ax.set_ylabel("observed fast rate")
    ax.set_title("Calibration (out-of-fold)"); plt.tight_layout(); plt.savefig(NB / "figs/case_calibration.png", dpi=110); plt.close()
    sc = StandardScaler().fit(X); lr = LogisticRegression(max_iter=1000).fit(sc.transform(X), yb)
    feats = [dict(name=n, mean=float(mu), std=float(sd), coef=float(c)) for n, mu, sd, c in zip(FEATS, sc.mean_, sc.scale_, lr.coef_[0])]
    json.dump(dict(features=feats, intercept=float(lr.intercept_[0]), target="AdoptionSpeed<=2", cv=cv2), open(OUT / "case_ranker.json", "w"))
    ea2 = dict(coef=dict(zip(FEATS, map(float, lr.coef_[0]))), worst_decile_calibration_gap=float(np.abs(fp - mp).max()),
               mean_pred_by_true=dict(fast=float(oofp[yb == 1].mean()), slow=float(oofp[yb == 0].mean())))
    # feed ranking demo on real rows: need x (1-p_fast), need random here only to show the mechanics
    print("ERROR ANALYSIS", json.dumps(ea2, indent=1)); case_report = dict(cv=cv2, extra=extra, folds=rows, error_analysis=ea2)
else:
    print("!! Adoption data not found: case ranker NOT trained. Needs train/train.csv.")
metrics["case_ranker"] = case_report
metrics["notes"] = "Vet cases in the app are synthetic. Feed priority = need * (1 - p_fast); a ranking heuristic, not a funding probability."
(OUT / "metrics.json").write_text(json.dumps(metrics, indent=1, default=float))
print("done; files:", sorted(p.name for p in OUT.iterdir()))
