"""Draws the crop pictures shared by the website (SVG) and the farmer app (PNG).
Run from the project root: python tools/crop_art.py   (needs: pip install pymupdf)"""
import math, pathlib
import pymupdf
ROOT = pathlib.Path(__file__).resolve().parent.parent
G, D = '#3E8E41', '#256B2E'
def p(d, fill='none', stroke='none', w=0): return f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'
def el(x, y, rx, ry, f, rot=0): return f'<g transform="rotate({rot} {x} {y})"><ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{f}"/></g>'
def turn(a, s, x=48, y=48): return f'<g transform="rotate({a} {x} {y})">{s}</g>'
def star(x, y, r, n=6):
    pts = [(x + (r if i % 2 == 0 else r * .32) * math.sin(math.pi * i / n), y - (r if i % 2 == 0 else r * .32) * .62 * math.cos(math.pi * i / n)) for i in range(2 * n)]
    return p('M' + ' L'.join(f'{a:.1f} {b:.1f}' for a, b in pts) + ' Z', D, D, 2)
def tomato(x, y, r): return el(x, y, r, r * .88, '#DE3B2C') + el(x - r * .4, y - r * .25, r * .2, r * .32, '#F2796A', 35) + star(x, y - r * .72, r * .62) + p(f'M{x} {y-r*.75} q1 -6 5 -9', stroke=D, w=4)
def finger(dx, dy, c, shade, rot): return f'<g transform="translate({dx} {dy}) rotate({rot} 48 20)">' + p('M43 16 C30 38 34 66 56 80 C61 83 65 79 61 75 C50 62 49 42 54 18 Z', c) + p('M46 24 C38 44 43 62 56 75', stroke=shade, w=2.5) + p('M44 17 L46 9 L53 10 L53 19 Z', D) + '</g>'
def tuber(x, y, l, r, c, rot, cut): return turn(rot, p(f'M{x-r} {y-l} C{x-r*1.35} {y} {x-r} {y+l*.7} {x} {y+l} C{x+r} {y+l*.7} {x+r*1.35} {y} {x+r} {y-l} Z', c) + el(x, y - l, r, r * .5, cut) + el(x, y - l, r * .7, r * .3, '#FFFDF4') + p(f'M{x-r*.5} {y-l*.3} h{r*.6} M{x} {y+l*.1} h{r*.6} M{x-r*.6} {y+l*.4} h{r*.5}', stroke='#4E3220', w=2.2), x, y)
kernels = ''.join(f'<rect x="{36+c*6.2}" y="{18+r*6.6}" width="5.2" height="5.6" rx="2" fill="{"#F9CC3D" if (r+c)%2 else "#F2B51D"}"/>' for r in range(9) for c in range(4))
def hatch(cx, cy, rx, ry, slope, gap):
    """Diagonal lines cut to an ellipse, so no clip path is needed."""
    out = ''
    for i in range(-4, 5):
        c = i * gap  # line: x = cx + c + slope * (y - cy)
        A, B, C = slope**2 / rx**2 + 1 / ry**2, 2 * c * slope / rx**2, c**2 / rx**2 - 1
        if (disc := B * B - 4 * A * C) > 0:
            y1, y2 = [(-B + k * math.sqrt(disc)) / (2 * A) for k in (-1, 1)]
            out += p(f'M{cx+c+slope*y1:.1f} {cy+y1:.1f} L{cx+c+slope*y2:.1f} {cy+y2:.1f}', stroke='#C27C14', w=2)
    return out
ART = {
 'tomato': tomato(60, 42, 21) + tomato(38, 58, 27),
 'pepper': turn(-24, p('M40 28 C26 46 34 74 66 84 C70 85 71 81 68 79 C54 70 54 48 58 28 Z', '#D92B22') + p('M41 38 C36 52 42 66 54 75', stroke='#F2796A', w=4) + p('M38 30 C40 20 58 20 60 30 C54 34 44 34 38 30 Z', G) + p('M49 22 C49 14 53 10 58 9', stroke=D, w=5)),
 'onion': p('M48 16 C48 30 80 36 80 58 C80 76 64 84 48 84 C32 84 16 76 16 58 C16 36 48 30 48 16 Z', '#A8406B') + p('M48 26 C36 40 30 54 36 82 M48 26 C60 40 66 54 60 82 M48 26 V84', stroke='#D68AA8', w=2.5) + p('M44 26 C46 20 45 14 42 9 M48 24 V7 M52 26 C50 20 51 14 55 10', stroke='#8E9B4A', w=3.5) + p('M42 85 l-3 5 M48 85 v6 M54 85 l3 5', stroke='#8A6A4A', w=2),
 'okra': ''.join(turn(a, p(f'M{x-9} 26 C{x-10} 52 {x-5} 74 {x} 88 C{x+5} 74 {x+10} 52 {x+9} 26 Z', c) + p(f'M{x-3} 30 L{x-1} 78 M{x+4} 30 L{x+1} 78', stroke=D, w=1.8) + p(f'M{x-10} 27 C{x-9} 18 {x+9} 18 {x+10} 27 Z M{x} 20 V9', D, D, 4)) for a, x, c in [(26, 62, '#5BA84C'), (-22, 36, '#6DBB58')]),
 'garden_egg': ''.join(turn(a, el(x, y, 17, 23, c) + el(x - 6, y - 2, 3.5, 9, '#FFFFFF', 8) + star(x, y - 19, 13, 5) + p(f'M{x} {y-20} V{y-31}', stroke=D, w=5), x, y) for a, x, y, c in [(24, 63, 50, '#F1D77A'), (-14, 36, 58, '#FBF0C4')]),
 'plantain': '<g transform="translate(0 6) scale(.88)">' + finger(16, 2, '#8DB53C', '#6A932A', -26) + finger(4, 5, '#A9C644', '#7FA233', -6) + finger(-8, 6, '#C6D44E', '#97AE38', 16) + '</g>',
 'cassava': tuber(62, 50, 30, 10, '#7A4B2C', 32, '#EADBC0') + tuber(37, 50, 33, 12, '#8F5B37', -12, '#F3E7CF'),
 'yam': tuber(66, 52, 26, 14, '#6B4A33', 24, '#EBDDBF') + tuber(38, 52, 30, 19, '#84603F', -10, '#F5E9CC'),
 'maize': turn(16, el(48, 46, 15, 34, '#E3A413') + kernels + p('M48 90 C24 84 24 56 30 38 C36 56 42 72 48 90 Z', G) + p('M48 90 C72 84 72 56 66 38 C60 56 54 72 48 90 Z', D)),
 'pineapple': el(48, 62, 21, 27, '#EDA52A') + hatch(48, 62, 20, 26, .55, 9) + hatch(48, 62, 20, 26, -.55, 9) + ''.join(turn(a, p('M42 38 C40 24 45 12 48 5 C51 12 56 24 54 38 Z', c), 48, 38) for a, c in [(-48, D), (48, D), (-24, G), (24, G), (0, '#58A852')]),
}
for name, body in ART.items():
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">{body}</svg>'
    (ROOT / f'web/public/crops/{name}.svg').write_text(svg, encoding='utf-8')
    pix = pymupdf.open(stream=svg.encode(), filetype='svg')[0].get_pixmap(matrix=pymupdf.Matrix(3, 3), alpha=True)
    pix.save(ROOT / f'mobile/assets/crops/{name}.png')
