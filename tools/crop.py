# Cuts the generated 3x3 photo sheets (assets/src/gN.png) into one round photo
# per ingredient/dish (assets/img/<id>.webp). Bowls are cropped to the food
# inside the rim; plates keep the plate; drinks keep a padded square.
import sys, os
from PIL import Image, ImageDraw
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "assets", "src"); OUT = os.path.join(HERE, "..", "assets", "img")
os.makedirs(OUT, exist_ok=True)
SHEETS = {
 "g1": ("bowl", ["p-chicken","p-pargit","p-entrecote","p-ground","p-schnitzel","p-veggie","r-mex-rice","r-white-rice","b-black-beans"]),
 "g2": ("bowl", ["b-red-beans","t-lettuce","t-tomato","t-onion","t-corn","t-peppers","t-cabbage","t-cilantro","t-jalapeno"]),
 "g3": ("bowl", ["x-guac","x-cheddar","x-sour","x-egg","s-chipotle","s-garlic","s-salsa","s-verde","s-bbq"]),
 "g4": ("plate", ["d-flour","d-whole","d-spinach","d-gf","h-mild","h-medium","h-hot","base-tortilla","base-bowl"]),
 "g5": ("plate", ["i-tortilla","i-bowl","i-tacos","i-quesadilla","i-kids","i-nachos-grande","i-nachos","i-fries","i-sweet-fries"]),
 "g6": ("plate", ["i-onion-rings","i-potato-balls","i-empanadas","i-poppers","i-corn","i-churros","i-tres","i-salad","i-rice-beans"]),
 "g7": ("drink", ["i-cola","i-cola-zero","i-sprite","i-water","i-lemonade","i-horchata","i-corona","i-oj","i-icetea"]),
}
SIZE = 260
for sheet, (kind, ids) in SHEETS.items():
    im = Image.open(os.path.join(SRC, sheet + ".png")).convert("RGB")
    W, H = im.size; cw, ch = W / 3, H / 3
    a = np.asarray(im).astype(int)
    for k, name in enumerate(ids):
        r, c = divmod(k, 3)
        x0, y0, x1, y1 = int(c * cw), int(r * ch), int((c + 1) * cw), int((r + 1) * ch)
        cell = a[y0:y1, x0:x1]
        mask = (cell.min(axis=2) < 228)
        if kind == "drink":  # ignore bits of the neighbours that reach into the cell edges
            bh, bw = mask.shape; m = int(bh * .07); mask[:m] = False; mask[-m:] = False; mask[:, :m] = False; mask[:, -m:] = False
        ys, xs = np.nonzero(mask)
        if len(xs) < 50: print("empty", name); continue
        # robust bbox (ignore faint shadow pixels)
        bx0, bx1 = np.percentile(xs, 0.5), np.percentile(xs, 99.5)
        by0, by1 = np.percentile(ys, 0.5), np.percentile(ys, 99.5)
        cx, cy = x0 + (bx0 + bx1) / 2, y0 + (by0 + by1) / 2
        if kind == "drink":
            half = min(max(bx1 - bx0, by1 - by0) / 2 * 1.06, cw / 2 - cw * .07)
            cx = min(max(cx, x0 + half), x1 - half); cy = min(max(cy, y0 + half), y1 - half)
            box = (cx - half, cy - half, cx + half, cy + half)
            crop = im.crop(tuple(map(int, box))).resize((SIZE, SIZE), Image.LANCZOS)
        else:
            rad = min(bx1 - bx0, by1 - by0) / 2
            f = 0.80 if kind == "bowl" else 0.96
            if name.startswith("h-") or name.startswith("d-"): f = 0.9
            rr = rad * f
            box = (cx - rr, cy - rr, cx + rr, cy + rr)
            crop = im.crop(tuple(map(int, box))).resize((SIZE, SIZE), Image.LANCZOS)
        crop.save(os.path.join(OUT, name + ".webp"), "WEBP", quality=74, method=6)
print("done", len(os.listdir(OUT)))
