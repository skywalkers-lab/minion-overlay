"""out/<map>.json + overrides → presets.json (트랙 ID별 코너·구간 비율) + 확인 그림 dbg/final-<map>.png"""
import sys, os, json, math, re
import numpy as np
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ.get('TRACKMAPS_WORK', os.path.join(os.getcwd(), '.trackmaps-work'))
os.makedirs(f'{WORK}/out', exist_ok=True); os.makedirs(f'{WORK}/dbg', exist_ok=True)
sys.path.insert(0, HERE)
from overrides import O, TRACK
from extract import load, box_mean

def numkey(s):
    m = re.match(r'(\d+)(.*)', s)
    return (int(m.group(1)), m.group(2))

def curvature(Q, k):
    n = len(Q)
    h = np.arctan2(np.roll(Q, -k, 0)[:, 1] - Q[:, 1], np.roll(Q, -k, 0)[:, 0] - Q[:, 0])
    dh = np.angle(np.exp(1j * (h - np.roll(h, 1))))
    return dh  # 칸당 진행 방향 변화 (+ = 그림 좌표에서 시계 방향 = 오른쪽)

def lis_mask(fs):
    """번호 순 f에서 가장 긴 증가 부분열 (앵커)."""
    n = len(fs); best = [1] * n; prev = [-1] * n
    for i in range(n):
        for j in range(i):
            if fs[j] < fs[i] and best[j] + 1 > best[i]: best[i] = best[j] + 1; prev[i] = j
    i = int(np.argmax(best)); keep = set()
    while i >= 0: keep.add(i); i = prev[i]
    return [i in keep for i in range(n)]

def features(name, Q, style):
    """직선 모드/DRS 구간 (점선), 스피드 트랩, 감지·활성 점."""
    rgb = load(f"{os.environ.get('TRACKMAPS', 'H:/trackmaps')}/{name}.png")
    H, W, _ = rgb.shape
    mx = rgb.max(2); mn = rgb.min(2)
    dark = mx < 75
    near = box_mean(dark, max(3, int(4 * W / 960)))
    n = len(Q)
    def proj(xs, ys, maxd):
        fs = []
        for x, y in zip(xs, ys):
            d = np.hypot(Q[:, 0] - x, Q[:, 1] - y); i = int(d.argmin())
            if d[i] <= maxd: fs.append(i / n)
        return np.array(fs)
    def col(c, tol):
        return (np.abs(rgb - np.array(c)).max(2) < tol)
    sc = W / 960 if style == '2026' else W / 1542 * 1.2
    if style == '2026':
        dash = col((230, 40, 50), 60) & (near < 0.02)
    else:
        g = col((60, 200, 60), 70) & (near < 0.02)
        dash = g & (box_mean(g, int(6 * sc)) < 0.45)
    ys, xs = np.nonzero(dash)
    if len(xs) > 4000:
        sel = np.random.default_rng(0).choice(len(xs), 4000, replace=False); xs, ys = xs[sel], ys[sel]
    fs = np.sort(proj(xs, ys, 40 * sc))
    zones = []
    if len(fs):
        # 순환 구간 묶기
        gaps = np.diff(np.concatenate([fs, [fs[0] + 1]]))
        cut = np.nonzero(gaps > 0.012)[0]
        if len(cut) == 0: zones = [(fs[0], fs[-1])]
        else:
            starts = [(c + 1) % len(fs) for c in cut]
            for k, s in enumerate(starts):
                e = cut[(k + 1) % len(cut)] if len(cut) > 1 else cut[0]
                a, b = fs[s], fs[e]
                span = (b - a) % 1
                cnt = (e - s) % len(fs) + 1
                if span >= 0.02 and cnt >= 15: zones.append((float(a), float(b)))
    # 트랙 위 점들
    def blobs(mask, mind):
        ys, xs = np.nonzero(mask)
        pts = []
        for x, y in zip(xs, ys):
            for p in pts:
                if abs(p[0] / p[2] - x) < mind and abs(p[1] / p[2] - y) < mind: p[0] += x; p[1] += y; p[2] += 1; break
            else: pts.append([x, y, 1])
        return [(p[0] / p[2], p[1] / p[2], p[2]) for p in pts if p[2] >= 12 * sc]
    onT = near > 0.15
    if style == '2026':
        st = blobs(col((215, 235, 80), 45) & onT, 12 * sc)
        ot = blobs(col((110, 200, 150), 45) & onT, 8 * sc)
    else:
        st = blobs(col((240, 60, 240), 50) & onT, 14 * sc)
        ot = blobs(col((60, 200, 60), 60) & onT, 14 * sc)
    def fofs(bl):
        out = []
        for x, y, c in bl:
            d = np.hypot(Q[:, 0] - x, Q[:, 1] - y); i = int(d.argmin())
            if d[i] < 12 * sc: out.append(round(i / n, 4))
        return sorted(out)
    return [(round(a, 4), round(b, 4)) for a, b in zones], fofs(st), fofs(ot)

def run(tid, name):
    d = json.load(open(f'{WORK}/out/{name}.json'))
    Q = np.array(d['path']); n = len(Q); W = d['W']
    labs = [(a['x'], a['y']) for a in d['labels']]
    o = O.get(name, {})
    def free(x, y):
        return int(np.hypot(Q[:, 0] - x, Q[:, 1] - y).argmin())
    if 'all' in o:
        items = [(nm, x, y) for nm, x, y in o['all']]
    else:
        det = [(x, y) for x, y in labs if not any(abs(x - a) < 10 and abs(y - b) < 10 for a, b in o.get('drop', []))]
        adds = o.get('add', [])
        if 'names' in o:
            allp = sorted([(free(x, y), None, x, y) for x, y in det] + [(free(x, y), nm, x, y) for nm, x, y in adds])
            assert len(allp) == len(o['names']), (name, len(allp), len(o['names']))
            items = [(nm, x, y) for nm, (_, _, x, y) in zip(o['names'], allp)]
        else:
            N = len(det) + len(adds)
            used = {nm for nm, _, _ in adds}
            rest = [str(i) for i in range(1, N + 1) if str(i) not in used]
            dets = sorted(det, key=lambda p: free(*p))
            items = [(nm, x, y) for nm, (x, y) in zip(rest, dets)] + list(adds)
        items.sort(key=lambda t: numkey(t[0]))
    fi = [free(x, y) for _, x, y in items]
    fs = [i / n for i in fi]
    ok = lis_mask(fs)
    for k in range(len(items)):
        if ok[k]: continue
        lo = max([fs[j] for j in range(k) if ok[j]], default=0.0)
        hi = min([fs[j] for j in range(k + 1, len(items)) if ok[j]], default=1.0)
        _, x, y = items[k]
        idx = np.arange(int(lo * n) + 1, int(hi * n))
        if len(idx) == 0: continue
        i = idx[np.hypot(Q[idx, 0] - x, Q[idx, 1] - y).argmin()]
        fi[k] = int(i); fs[k] = i / n; ok[k] = True
    bad = [items[k][0] for k in range(1, len(fs)) if fs[k] <= fs[k - 1]]
    # 곡률 (진행 방향 변화) — 몇 칸 단위로
    kk = max(2, int(3 * W / 960))
    cv = curvature(Q, kk)
    cvs = np.convolve(np.concatenate([cv[-10:], cv, cv[:10]]), np.ones(9) / 9, 'same')[10:-10]
    corners = []
    m = len(items)
    for k in range(m):
        i0 = fi[k]
        prevI = fi[k - 1] - n if k > 0 else fi[-1] - n
        nextI = fi[k + 1] if k + 1 < m else fi[0] + n
        gapP = i0 - prevI; gapN = nextI - i0
        win = max(2, int(min(0.006 * n, 0.4 * gapP, 0.4 * gapN)))
        apex = i0  # 라벨을 트랙에 내린 점 (곡률 봉우리로 옮기면 붙은 코너끼리 섞인다)
        pk = float(np.abs(cvs[[(i0 + j) % n for j in range(-win, win + 1)]]).max())
        # 진입·탈출: 곡률이 봉우리의 25% 아래로 떨어지는 곳, 이웃까지 거리의 절반, 최대 1.5% 랩
        lim = 0.25 * pk
        maxs = int(0.015 * n); mins = int(0.005 * n)
        e = apex
        while apex - e < min(maxs, 0.5 * (apex - prevI)) and abs(cvs[(e - 1) % n]) > lim: e -= 1
        x = apex
        while x - apex < min(maxs, 0.5 * (nextI - apex)) and abs(cvs[(x + 1) % n]) > lim: x += 1
        e = min(e, apex - mins); x = max(x, apex + mins)
        e = max(e, int(apex - 0.5 * (apex - prevI))); x = min(x, int(apex + 0.5 * (nextI - apex)))
        turn = float(cvs[[(i0 + j) % n for j in range(-win, win + 1)]].sum())
        deg = abs(turn) * 180 / math.pi
        dr = 'RIGHT' if turn > 0 else 'LEFT'
        corners.append(dict(n=items[k][0], apex=round((apex % n) / n, 5), entry=round((e % n) / n, 5), exit=round((x % n) / n, 5), dir=dr, deg=round(deg),
                            lx=round(items[k][1] - Q[apex % n][0], 1), ly=round(items[k][2] - Q[apex % n][1], 1)))
    zones, st, ot = features(name, Q, d['style'])
    # 지도 모양 (정렬용): 256점, 1000 상자
    P = Q[np.linspace(0, n, 256, endpoint=False).astype(int)]
    mn_, mx_ = P.min(0), P.max(0); s = 1000 / max(mx_ - mn_)
    shape = np.round((P - mn_) * s).astype(int).flatten().tolist()
    res = dict(trackId=tid, map=name, style=d['style'], lenPx=round(d['len_px'], 1), sectors=[round(d['s2'], 4), round(d['s3'], 4)], corners=corners,
               zones=zones, speedTrap=st, markers=ot, shape=shape, labelScale=round(1000 / (max(mx_ - mn_)), 4))
    draw(name, d, Q, res, items)
    print(f"{tid:2d} {name:12s} n={len(corners):2d} bad={bad} zones={len(zones)} {[(round(a,3),round(b,3)) for a,b in zones]} st={st} mk={ot} dirs={''.join(c['dir'][0] for c in corners)}")
    return res

def draw(name, d, Q, res, items):
    rgb = load(f"{os.environ.get('TRACKMAPS', 'H:/trackmaps')}/{name}.png")
    im = Image.fromarray(np.uint8(rgb)).convert('RGB')
    im = Image.blend(im, Image.new('RGB', im.size, 'white'), 0.45)
    dr = ImageDraw.Draw(im)
    n = len(Q); W = d['W']; sc = W / 960 if d['style'] == '2026' else W / 1542 * 1.6
    try: font = ImageFont.truetype('arialbd.ttf', int(13 * sc))
    except Exception: font = None
    for a, b in res['zones']:
        i, j = int(a * n), int(b * n)
        rng = range(i, j if j > i else j + n)
        for t in rng: dr.line([tuple(Q[t % n]), tuple(Q[(t + 1) % n])], fill=(0, 200, 0), width=int(5 * sc))
    for c in res['corners']:
        i, j = int(c['entry'] * n), int(c['exit'] * n)
        rng = range(i, j if j >= i else j + n)
        colr = (230, 120, 0) if c['dir'] == 'RIGHT' else (0, 120, 230)
        for t in rng: dr.line([tuple(Q[t % n]), tuple(Q[(t + 1) % n])], fill=colr, width=int(3 * sc))
        p = Q[int(c['apex'] * n) % n]
        r = 4 * sc
        dr.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=(0, 0, 0))
        dr.text((p[0] + 5 * sc, p[1] - 16 * sc), c['n'], fill=(200, 0, 0), font=font)
    for f in res['speedTrap']:
        p = Q[int(f * n)]; dr.rectangle([p[0] - 6, p[1] - 6, p[0] + 6, p[1] + 6], outline=(255, 0, 255), width=3)
    p = Q[0]; dr.line([(p[0] - 12 * sc, p[1]), (p[0] + 12 * sc, p[1])], fill=(0, 0, 0), width=3)
    for f in res['sectors']:
        p = Q[int(f * n) % n]; dr.rectangle([p[0] - 5, p[1] - 5, p[0] + 5, p[1] + 5], outline=(0, 0, 0), width=2)
    im.save(f'{WORK}/dbg/final-{name}.png')

if __name__ == '__main__':
    only = sys.argv[1:]
    out = {}
    for tid, name in TRACK.items():
        if only and name not in only: continue
        out[tid] = run(tid, name)
    if not only:
        json.dump(out, open(f'{WORK}/presets.json', 'w'))
