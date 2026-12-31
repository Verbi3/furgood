# Fake data to test code paths ONLY. Never used for reported numbers.
import numpy as np, pandas as pd
from pathlib import Path
from PIL import Image
r = np.random.default_rng(1); b = Path("/tmp/furgood_smoke"); (b/"petfinder-pawpularity-score/train").mkdir(parents=True, exist_ok=True)
(b/"petfinder-adoption-prediction/train").mkdir(parents=True, exist_ok=True)
n = 120; ids = [f"id{i}" for i in range(n)]
for i in ids: Image.fromarray(r.integers(0,255,(64,64,3),dtype=np.uint8)).save(b/f"petfinder-pawpularity-score/train/{i}.jpg")
pd.DataFrame({"Id": ids, "Pawpularity": r.integers(1,101,n)}).to_csv(b/"petfinder-pawpularity-score/train.csv", index=False)
m = 600
pd.DataFrame({"Type": r.integers(1,3,m), "Age": r.integers(0,60,m), "Health": r.integers(1,4,m), "Vaccinated": r.integers(1,4,m),
 "Sterilized": r.integers(1,4,m), "Fee": r.integers(0,200,m), "PhotoAmt": r.integers(0,10,m), "Description": ["x"*int(k) for k in r.integers(0,300,m)],
 "Quantity": r.integers(1,4,m), "AdoptionSpeed": r.integers(0,5,m)}).to_csv(b/"petfinder-adoption-prediction/train/train.csv", index=False)
