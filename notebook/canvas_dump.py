# Renders images through a REAL Chrome canvas exactly as CONTRACT.md says, dumps 224x224 RGBA pixels.
import sys, json, base64, numpy as np
from pathlib import Path
from playwright.sync_api import sync_playwright
paths = sys.argv[2:]; out = sys.argv[1]
JS = """async ([b64]) => {
  const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i);
  const bmp = await createImageBitmap(new Blob([u]), {imageOrientation:'from-image'});
  const c = document.createElement('canvas'); c.width=224; c.height=224; const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high'; ctx.drawImage(bmp,0,0,224,224);
  return Array.from(ctx.getImageData(0,0,224,224).data);
}"""
arr = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless=True)
    pg = b.new_page()
    for f in paths:
        arr.append(np.array(pg.evaluate(JS, [base64.b64encode(Path(f).read_bytes()).decode()]), np.uint8).reshape(224,224,4))
    ver = b.version; b.close()
np.savez(out, px=np.stack(arr), chrome=ver)
print("chrome", ver, len(arr))
