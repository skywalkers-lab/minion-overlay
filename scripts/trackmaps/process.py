"""지도 하나 처리: 중심선 → 방향/출발선 → 번호 원 → 경로 위 비율. 디버그 그림 + JSON.
python -I process.py <name> [radii]
"""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ.get('TRACKMAPS_WORK', os.path.join(os.getcwd(), '.trackmaps-work'))
os.makedirs(f'{WORK}/out', exist_ok=True); os.makedirs(f'{WORK}/dbg', exist_ok=True)
sys.path.insert(0, HERE)
from trace2 import run
from orient import orient, reorder
from labels import find

MAPS = os.environ.get('TRACKMAPS', 'H:/trackmaps')

def project(Q, x, y):
    d = np.hypot(Q[:, 0] - x, Q[:, 1] - y)
    i = int(d.argmin())
    return i / len(Q), float(d[i]), i

def main(name, radii=None, style=None):
    src = f'{MAPS}/{name}.png'
    r = run(src, style)
    o = orient(r['P'].tolist(), r['plab'])
    Q = reorder(r['P'], o)
    W = r['rgb'].shape[1]
    st = r['style']
    if radii is None:
        radii = [8.5, 9.5, 10.5, 11.5] if st == '2026' else [18, 20, 22, 24, 26]
        if st == '2026': radii = [x * W / 960 for x in radii]
        else: radii = [x * W / 1542 for x in radii]
    pts = find(r['rgb'], st, radii)
    labs = []
    for (x, y, R, v) in pts:
        f, dist, i = project(Q, x, y)
        sc = W / 960 if st == '2026' else W / 1542
        if st == '2026' and not (21 * sc <= dist <= 36 * sc and v >= 0.27): continue
        labs.append(dict(x=x, y=y, R=R, score=round(v, 3), f=f, dist=dist))
    labs.sort(key=lambda a: a['f'])
    out = dict(name=name, style=st, W=W, H=r['rgb'].shape[0], len_px=r['tot'], s2=o['s2'], s3=o['s3'], path=np.round(Q, 2).tolist(), labels=labs)
    json.dump(out, open(f'{WORK}/out/{name}.json', 'w'))
    im = Image.fromarray(np.uint8(r['rgb'])).convert('RGB')
    im = Image.blend(im, Image.new('RGB', im.size, 'white'), 0.35)
    dr = ImageDraw.Draw(im)
    for i in range(len(Q)):
        t = i / len(Q)
        dr.line([tuple(Q[i]), tuple(Q[(i + 1) % len(Q)])], fill=(int(255 * t), 0, int(255 * (1 - t))), width=1)
    dr.ellipse([Q[0][0] - 6, Q[0][1] - 6, Q[0][0] + 6, Q[0][1] + 6], outline=(0, 200, 0), width=3)
    for f in (o['s2'], o['s3']):
        p = Q[int(f * len(Q)) % len(Q)]
        dr.rectangle([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], outline=(0, 160, 0), width=2)
    try: font = ImageFont.truetype('arial.ttf', max(12, int(14 * W / 960)))
    except Exception: font = None
    for k, a in enumerate(labs):
        q = Q[int(a['f'] * len(Q)) % len(Q)]
        dr.line([(a['x'], a['y']), tuple(q)], fill=(0, 150, 255), width=1)
        dr.ellipse([a['x'] - a['R'], a['y'] - a['R'], a['x'] + a['R'], a['y'] + a['R']], outline=(0, 150, 255), width=1)
        dr.text((a['x'] + a['R'] + 1, a['y'] - a['R'] - 4), f'#{k}', fill=(0, 90, 255), font=font)
    os.makedirs(f'{WORK}/dbg', exist_ok=True)
    im.save(f'{WORK}/dbg/{name}.png')
    print(f"{name}: style={st} fwd={o['fwd']} labels={len(labs)} s2={o['s2']:.3f} s3={o['s3']:.3f} len={r['tot']:.0f} " + ' '.join(f"#{k}:{a['f']:.3f}/{a['dist']:.0f}/{a['score']}" for k, a in enumerate(labs)))

if __name__ == '__main__':
    os.makedirs(f'{WORK}/out', exist_ok=True)
    for n in sys.argv[1:]:
        try: main(n)
        except Exception as e: print(n, 'ERROR', repr(e))
