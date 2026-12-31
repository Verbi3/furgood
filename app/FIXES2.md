# FIXES2: photo uploaded while the model is still loading

Commit: 195897b07a58f45d0ff674461e4a608f8ad7064c on Verbi3/furgood. Only `app/app.js` changed in the app (plus test files). Nothing else touched.

## Behavior now
- Upload during load: the photo is queued. Message: "Model still loading (NN%)… Your photo will be analysed as soon as it is ready." The percent comes from the backbone download (bytes read / content-length); without content-length it shows MB. The top status line also shows "Loading models NN%…".
- When loading ends, the queued photo is analysed automatically. If two photos are queued, the latest wins.
- Type, size and empty-file checks still run first, before queueing.
- Failure text shows only on a real load error ("Models failed to load…") or after 90 s ("Model load timed out after 90 s.").
- Not changed (out of scope): the case feed still renders after the model load finishes.

## Test: backbone.onnx streamed slowly (10 chunks, 600 ms apart) by `tools/test-slow.js`
```
during load msg1: Model still loading (30%)… Your photo will be analysed as soon as it is ready.
during load msg2: Model still loading (60%)… Your photo will be analysed as soon as it is ready.
status: Loading models 60%…
PASS A: shows still loading, not failure
PASS A: progress percent shown and grows  | 30 -> 60
PASS A: photo analysed automatically after load  | mid band
PASS B: corrupt file also queued
PASS B: then "Could not read that image"  | Could not read that image. It may be damaged or an unsupported format (for example HEIC).
PASS C: second photo wins (pet analysed, no non-pet message)
PASS D: queued first
PASS D: real error shows failure text  | Models failed to load (Failed to fetch). Offline? Glow-Up is disabled; the case list uses most-urgent order.
PASS E: timeout shows failure text  | Model load timed out after 90 s.
PASS F: fast load, photo analysed
ALL PASS
```
Scenario E uses a test-only 3 s timeout override (`window.FG_LOAD_TIMEOUT_MS`); production default is 90 s.

## Regression
Full suite `tools/test.js`: ALL PASS (`test-output.txt`).

## Live
```
app/ 200
```
Live app.js contains the new code (grep loadDone). Deployed from `/Users/vaniabao/.kiro/crew/scratch/18f45b10/furgood-deploy`; remote origin = https://github.com/Verbi3/furgood.git.
