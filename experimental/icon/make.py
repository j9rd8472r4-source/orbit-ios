#!/usr/bin/env python3
"""Every size of Experimental's icon, from Signal-yellow-1024.png (Nozza's finished icon: never redraw, recolour, crop or
round it). Nearest-neighbour only, so the pixels stay sharp; no transparency.   python3 experimental/icon/make.py  (needs Pillow)"""
import os, re
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
WEB, PAGES = os.path.join(HERE, '../web'), os.path.join(HERE, '../../Signal/Web')
icon = Image.open(os.path.join(HERE, 'Signal-yellow-1024.png')).convert('RGB')
for name, n in (('60x60@2x', 120), ('60x60@3x', 180), ('76x76@2x~ipad', 152), ('83.5x83.5@2x~ipad', 167)):
    icon.resize((n, n), Image.NEAREST).save(os.path.join(HERE, f'SignalIcon{name}.png'))
icon.resize((192, 192), Image.NEAREST).save(os.path.join(WEB, 'icon-AppIcon.png'))

# the same picture as shapes, one per colour, for the header and the start screen (they are SVG)
grid = icon.resize((32, 32), Image.NEAREST)
assert grid.resize((1024, 1024), Image.NEAREST).tobytes() == icon.tobytes(), 'the icon is not a 32 x 32 grid'
runs = {}
for y in range(32):
    x = 0
    while x < 32:
        c, end = grid.getpixel((x, y)), x
        while end < 32 and grid.getpixel((end, y)) == c: end += 1
        runs.setdefault('#%02x%02x%02x' % c, []).append(f'M{x} {y}h{end - x}v1h-{end - x}z')
        x = end
ground = max(runs, key=lambda c: c == '#%02x%02x%02x' % grid.getpixel((0, 0)))
mark = f'<rect width="32" height="32" fill="{ground}"/>' + ''.join(f'<path fill="{c}" d="{"".join(d)}"/>' for c, d in runs.items() if c != ground)

def page(name):
    with open(os.path.join(PAGES, name), encoding='utf-8') as f: return re.sub(r'<metadata>.*?</metadata>', '', f.read(), flags=re.S)
def cut(s, start, end, new):
    assert s.count(start) == 1 and s.count(end) >= 1, start
    a = s.index(start)
    return s[:a] + new + s[s.index(end, a):]
def save(name, s):
    with open(os.path.join(WEB, name), 'w', encoding='utf-8', newline='\n') as f: f.write(s)

# header: in the old tile's place and size, beside the same SIGNAL lettering
save('signal-header.svg', cut(page('signal-header.svg'), '<g transform="translate(2 4) scale(.4)">', '<path transform="translate(49 8)"',
     f'<g transform="translate(3 5) scale(1.1875)" shape-rendering="crispEdges">{mark}</g>'))
# start screen: where the S drew itself, arriving when its waves used to pop; the stars, streaks and timing stay
save('signal-loader.svg', cut(page('signal-loader.svg'), '<g transform="translate(45 68) scale(0.5) translate(-50 -50)">', '</svg>',
     f'<g class="w w1"><g transform="translate(25 48) scale(1.25)" shape-rendering="crispEdges">{mark}</g></g></g>'))
