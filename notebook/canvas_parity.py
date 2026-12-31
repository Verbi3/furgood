# PIL (notebook prep) vs real Chrome canvas resize (CONTRACT.md browser recipe) on 200 seeded random train photos.
import json, subprocess, sys, numpy as np, pandas as pd, onnxruntime as ort
from pathlib import Path
from PIL import Image
R = Path(__file__).resolve().parent.parent; D = R / "data/petfinder-pawpularity-score"
ids = pd.read_csv(D / "train.csv").Id.values; rs = np.random.default_rng(123); pick = rs.choice(len(ids), 200, replace=False)
files = [str(D / "train" / f"{ids[i]}.jpg") for i in pick]
subprocess.run([sys.executable, str(R / "notebook/canvas_dump.py"), "/tmp/canvas200.npz", *files], check=True)
z = np.load("/tmp/canvas200.npz"); px = z["px"]
M = np.array([0.485, 0.456, 0.406], np.float32); S = np.array([0.229, 0.224, 0.225], np.float32)
norm = lambda a: ((a.astype(np.float32) / 255 - M) / S).transpose(2, 0, 1)[None].astype(np.float32)
sess = ort.InferenceSession(str(R / "models/backbone.onnx"), providers=["CPUExecutionProvider"])
head = json.load(open(R / "models/photo_head.json")); w = np.array(head["weights"]); b = head["bias"]; lo, hi = head["bands"]["low_max"], head["bands"]["high_min"]
band = lambda s: 0 if s <= lo else (2 if s >= hi else 1)
fd, sd, pxd, bp, bc, pet = [], [], [], [], [], []
for f, c in zip(files, px):
    a = np.asarray(Image.open(f).convert("RGB").resize((224, 224), Image.BILINEAR))
    fp, lp = sess.run(["features", "logits"], {"input": norm(a)}); fc, lc = sess.run(["features", "logits"], {"input": norm(c[..., :3])})
    pxd.append(np.abs(a.astype(int) - c[..., :3].astype(int)).mean()); fd.append(np.abs(fp - fc).max()); sd.append(abs(float(fp[0] @ w + b) - float(fc[0] @ w + b)))
    bp.append(band(float(fp[0] @ w + b))); bc.append(band(float(fc[0] @ w + b)))
    def pm(l): e = np.exp(l[0] - l[0].max()); e /= e.sum(); return e[151:269].sum() + e[281:286].sum()
    pet.append((pm(lp) >= .5) == (pm(lc) >= .5))
bp, bc = np.array(bp), np.array(bc)
out = {"chrome": str(z["chrome"]), "n": len(files), "mean_abs_pixel_diff_0_255": float(np.mean(pxd)), "max_abs_feature_diff_max": float(np.max(fd)),
       "feature_diff_median": float(np.median(fd)), "score_abs_diff_mean": float(np.mean(sd)), "score_abs_diff_max": float(np.max(sd)),
       "band_agreement": float((bp == bc).mean()), "band_flips": int((bp != bc).sum()), "band_flips_by_one_step_only": bool((np.abs(bp - bc) <= 1).all()),
       "pet_check_agreement_at_0.5": float(np.mean(pet)), "first_20_band_agreement": float((bp[:20] == bc[:20]).mean()), "first_20_feature_diff_max": float(np.max(fd[:20]))}
print(json.dumps(out, indent=1)); (R / "models/resize_parity.json").write_text(json.dumps(out, indent=1))
