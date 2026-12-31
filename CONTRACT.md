# I/O contract (shared by notebook/models chat and app chat)

- models/backbone.onnx: input "input" float32 [1,3,224,224], RGB, /255, mean [0.485,0.456,0.406], std [0.229,0.224,0.225]; outputs "features" [1,576], "logits" [1,1000]. Opset 17, <= 20 MB.
- models/photo_head.json: {"weights":[576 floats],"bias":float,"bands":{"low_max":float,"high_min":float},"cv":{"rmse":f,"baseline_rmse":f,"r2":f,"spearman":f}}
- models/case_ranker.json: {"features":[{"name":str,"mean":f,"std":f,"coef":f}],"intercept":f,"target":"AdoptionSpeed<=2","cv":{"auc":f,"baseline_auc":f,"brier":f}}; p_fast = sigmoid(intercept + sum(coef*(x-mean)/std)).
- models/metrics.json: summary numbers for the app's "How it works" panel.

Derived rules (notebook-owned):
- Photo score s = bias + weights . features. Band: s <= low_max -> low; s >= high_min -> high; else mid. Never show a 0-100 score.
- Non-pet check: softmax(logits); pet mass = sum of classes 151-268 (dog) + 281-285 (cat). Reject if < 0.5 (threshold recorded in metrics.json).
- Feed priority = need * (1 - p_fast). need in [0,1] is set by the app. Vet cases are synthetic and labeled so.

Image preprocessing (exact, matches notebook `prep()`): NO crop, NO aspect-ratio keep. Resize the whole image to exactly 224x224 (width and height both forced; the shape is squashed), bilinear. Then RGB, float32, /255, subtract mean, divide by std, layout CHW, batch 1.
- Python: `Image.convert("RGB").resize((224,224), Image.BILINEAR)`.
- Browser: draw to a 224x224 canvas with `ctx.drawImage(img,0,0,224,224)` (set `imageSmoothingQuality="high"`), read `getImageData`, drop alpha. Honor EXIF orientation (`createImageBitmap(file,{imageOrientation:"from-image"})`).
- Known gap: PIL bilinear and canvas downscaling differ slightly; expect small feature diffs and band flips only near cutoffs.
Raw feature units for case_ranker (x before standardizing): age_months (months), type (1 dog, 2 cat), health (1 healthy, 2 minor, 3 serious), vaccinated (1 yes else 0), sterilized (1 yes else 0), fee (currency units as in data, MYR), photo_amt (count), desc_len (characters), quantity (animals in listing).
