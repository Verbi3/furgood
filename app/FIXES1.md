# FIXES1: live-check minor issues

Commit: d3a2b18bee1b180eae4b2ced6e088ee0c43bba80 on Verbi3/furgood (previous: 41d60c3). Layout unchanged except the items below.

| # | Fix | Where |
|---|---|---|
| 1 | metrics table is inside its own scroll box; long values wrap | `app.js` renderHow, `style.css` .scroll |
| 2 | favicon as inline SVG data link (no /favicon.ico request) | `index.html` |
| 3 | huge or exponent amounts: "That amount is too large. The demo maximum is $500.00."; extra decimals rounded to cents (10.555 -> 10.56, 0.001 -> "more than zero"); empty/negative still rejected | `app.js` parseAmt |
| 4 | receipt text cleared on dialog open and on each new submit, so a blocked gift never shows an old receipt | `app.js` |
| 5 | Reset kept as is; note under the button says it clears the rate-limit history and real limits must be server-side | `index.html` |
| 6 | 44px minimum for skip link, summary, Reset/Reshuffle, and radio labels at <=600px | `style.css` |
| 7 | not changed: the BODY stop is Tab leaving the last page element for the browser's own UI, not a page element. Sequence: `A#skip > BUTTON > BUTTON > BUTTON > INPUT#file > BODY > A#skip` |

## Local test (real models), new checks
```
PASS exponent rejected as too large
PASS huge rejected
PASS 99999999999 gives max-amount message  | That amount is too large. The demo maximum is $500.00.
PASS 0.001 rounds to zero -> more than zero  | The amount must be more than zero.
PASS 10.555 accepted, rounded to 10.56  | Illustrative fees: platform 3% $0.32 + processor 2.9% + $0.30 $0.61. Reaches the shelter after checks: $9.64.
PASS -0.5 still negative
PASS blocked gift shows no stale receipt  | ""
PASS rate limit: no stale receipt text in blocked dialog
PASS How it works fits 390px (metrics scroll in own box)  | 390 vs 390
PASS metrics box scrolls inside itself
PASS no 404 (favicon) on page load
PASS feed: tappable items >= 44px high at 390px
PASS skip link >= 44px when focused  | 44
PASS glow: tappable items >= 44px high
ALL PASS
```
Full output: `test-output.txt`.

## Live (after redeploy)
```
GET /furgood/app/ -> 200 5350B
GET /furgood/app/app.js -> 200 22857B
GET /furgood/app/style.css -> 200 3691B
GET /furgood/models/backbone.onnx -> 200 10181055B
status: Models ready (real, 23091 ms).
how scrollWidth 390 vs 390
amount msg: That amount is too large. The demo maximum is $500.00.
4xx/5xx: [] errors: []
```
Live page at 390px: no horizontal overflow on How it works, no 4xx/5xx responses, no page errors. Redeployed from `/Users/vaniabao/.kiro/crew/scratch/18f45b10/furgood-deploy`; `git remote -v` = origin https://github.com/Verbi3/furgood.git only.
