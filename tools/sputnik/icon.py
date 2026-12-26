# Sputnik's icon, 32 x 32 dots like Orbit's planet: the first satellite, four antennas swept back, on lime.
import math, os
from PIL import Image
LIME, INK, BONE, SHADE = (200, 255, 46), (13, 13, 12), (243, 238, 230), (96, 122, 30)
im = Image.new('RGB', (32, 32), LIME); px = im.load(); cx, cy, r = 11.5, 20.5, 8.6
def line(x0, y0, x1, y1):
    flat = abs(x1 - x0) > abs(y1 - y0); n = int(max(abs(x1 - x0), abs(y1 - y0)))
    for i in range(n + 1):
        x, y = round(x0 + (x1 - x0) * i / n), round(y0 + (y1 - y0) * i / n)
        for a in (0, 1):
            X, Y = (x, y + a) if flat else (x + a, y)
            if 0 <= X < 32 and 0 <= Y < 32: px[X, Y] = INK
for l in ((10, 13, 16, 1), (14, 14, 26, 3), (17, 17, 30, 9), (18, 21, 30, 20)): line(*l)
for x in range(32):
    for y in range(32):
        dx, dy = x - cx, y - cy
        if math.hypot(dx, dy) > r: continue
        u = dx * .7071 - dy * .7071           # along the way it flies: the seam between its two halves
        px[x, y] = BONE if -.75 < u < .75 else INK
        if px[x, y] == INK and math.hypot(x - 7, y - 19) < 3 and (x + y) % 2: px[x, y] = SHADE
base = os.path.join(os.path.dirname(__file__), '../../Sputnik/Assets.xcassets')
im.resize((1024, 1024), 0).save(f'{base}/AppIcon.appiconset/icon.png')
mark = Image.new('RGBA', (32, 32)); mark.putdata([(0, 0, 0, 0) if p == LIME else p + (255,) for p in im.getdata()]); mark.save(f'{base}/Mark.imageset/mark.png')
