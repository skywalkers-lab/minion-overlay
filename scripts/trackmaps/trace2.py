"""트랙 지도 → 중심선: 색 줄 픽셀을 격자 그래프로 잇고, 조각(라벨 상자 등으로 끊긴)을 끝점끼리 이어 한 바퀴를 만든다.
python -I trace2.py <png> <out.json> [debug.png] [style]
"""
import sys, os, json, math
from collections import deque
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract import load, classify, box_mean, PAL

def prep(path, style=None):
    rgb = load(path)
    H, W, _ = rgb.shape
    mx = rgb.max(2); mn = rgb.min(2)
    dark = mx < 75
    sat = (mx - mn > 90) & (mx > 120)
    if style is None:
        l6, o6, _ = classify(rgb, '2026'); l5, o5, _ = classify(rgb, '2025')
        # 2026: 분홍 S1 (220,20,100) / 2025: 빨강 S1 + 파랑 S2
        p6 = ((l6 == 0) & o6 & sat).sum(); p5 = ((l5 == 0) & o5 & sat).sum()
        style = '2026' if p6 > p5 else '2025'
    lab, ok, names = classify(rgb, style)
    s = W / 960.0
    r = max(3, int(round(4 * s)))
    darkFrac = box_mean(dark, r)
    line = sat & ok & (darkFrac > 0.25)
    return rgb, style, lab, line, names

def components(cells):
    keys = set(cells)
    comp = {}
    out = []
    for k in keys:
        if k in comp: continue
        q = deque([k]); comp[k] = len(out); cur = [k]
        while q:
            a = q.popleft()
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    b = (a[0] + dx, a[1] + dy, a[2])
                    if b in keys and b not in comp:
                        comp[b] = len(out); q.append(b); cur.append(b)
        out.append(cur)
    return out

def bfs(nodes, src):
    ns = set(nodes)
    dist = {src: 0}; prev = {src: None}
    q = deque([src])
    while q:
        a = q.popleft()
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                b = (a[0] + dx, a[1] + dy, a[2])
                if b in ns and b not in dist:
                    dist[b] = dist[a] + 1; prev[b] = a; q.append(b)
    return dist, prev

def spine(nodes):
    d0, _ = bfs(nodes, nodes[0])
    A = max(d0, key=d0.get)
    dA, prev = bfs(nodes, A)
    B = max(dA, key=dA.get)
    path = [B]
    while prev[path[-1]] is not None: path.append(prev[path[-1]])
    return path[::-1]

def build(path, style=None):
    rgb, style, lab, line, names = prep(path, style)
    H, W = line.shape
    g = max(2, int(round(2 * W / 960.0)))
    ys, xs = np.nonzero(line)
    cells = {}
    allc = {}
    for x, y, l in zip(xs, ys, lab[ys, xs]):
        k = (x // g, y // g)
        c = allc.setdefault(k, [0.0, 0.0, 0, [0, 0, 0]])
        c[0] += x; c[1] += y; c[2] += 1; c[3][l] += 1
    # 칸 = 다수 색. 색마다 따로 이어 붙인다 (서로 다른 섹터 선이 붙어 있어도 섞이지 않게)
    cells = {}
    for k, c in allc.items():
        cells[(k[0], k[1], int(np.argmax(c[3])))] = c[:3]
    # 갈림(교차) 지점: 둘레 고리에서 끊긴 덩어리가 3개 이상인 칸 → 주변을 지워 조각을 나눈다
    R = 3
    ring = [(dx, -R) for dx in range(-R, R)] + [(R, dy) for dy in range(-R, R)] + [(dx, R) for dx in range(R, -R, -1)] + [(-R, dy) for dy in range(R, -R, -1)]
    junc = []
    for k in cells:
        on = [((k[0] + dx, k[1] + dy, k[2]) in cells) for dx, dy in ring]
        runs = sum(1 for i in range(len(on)) if on[i] and not on[i - 1])
        if runs >= 3: junc.append(k)
    for k in junc:
        for dx in range(-R + 1, R):
            for dy in range(-R + 1, R):
                cells.pop((k[0] + dx, k[1] + dy, k[2]), None)
    comps = components(cells)
    segs = []
    for nodes in comps:
        if len(nodes) < 6: continue
        sp = spine(nodes)
        P = np.array([[cells[k][0] / cells[k][2], cells[k][1] / cells[k][2]] for k in sp])
        if len(P) < 4: continue
        # 자기 자신에 가까이 닫힌 고리인지 (끝점 거리 작고 길이 큼)
        segs.append((P, nodes[0][2]))
    # 짧은 조각 중 다른 조각 위에 겹친 것(줄 두께 잔여) 제거
    segs.sort(key=lambda t: len(t[0]), reverse=True)
    keep = []; kcls = []
    for P, cl in segs:
        if keep and len(P) < 15:
            allp = np.vstack(keep)
            dmin = np.min(np.hypot(allp[:, 0][None] - P[:, 0][:, None], allp[:, 1][None] - P[:, 1][:, None]), 1)
            if np.median(dmin) < 3 * g: continue
        keep.append(P); kcls.append(cl)
    return rgb, style, lab, line, names, (keep, kcls), g

def end_dir(P, at_end, k=6):
    if at_end:
        a, b = P[max(0, len(P) - 1 - k)], P[-1]
    else:
        a, b = P[min(len(P) - 1, k)], P[0]
    v = b - a
    return v / (np.linalg.norm(v) + 1e-9)

def link(segs, maxgap, cls=None):
    """조각을 끝점끼리 이어 순환 경로. 비용 = 거리 × (1 + 방향 어긋남)."""
    used = [False] * len(segs)
    order = [(0, False)]  # (조각, 뒤집힘)
    used[0] = True
    def tail(i, rev):
        P = segs[i][::-1] if rev else segs[i]
        return P[-1], end_dir(P, True)
    while True:
        i, rev = order[-1]
        p, d = tail(i, rev)
        best = None
        for j in range(len(segs)):
            if used[j]: continue
            for rj in (False, True):
                Q = segs[j][::-1] if rj else segs[j]
                q = Q[0]
                v = q - p; dist = np.linalg.norm(v)
                if dist > maxgap: continue
                qd = -end_dir(Q, False)  # Q 시작에서 안쪽 방향
                cos1 = (v @ d) / (dist + 1e-9) if dist > 1 else 1.0
                cos2 = qd @ d
                cost = dist * (1 + 1.5 * (1 - cos1)) + 30 * (1 - cos2) + (15 if cls is not None and cls[j] != cls[i] else 0)
                if best is None or cost < best[0]: best = (cost, j, rj)
        if best is None: break
        used[best[1]] = True
        order.append((best[1], best[2]))
    P = np.vstack([segs[i][::-1] if r else segs[i] for i, r in order])
    left = [len(segs[j]) for j in range(len(segs)) if not used[j]]
    return P, left

def resample(P, step):
    Q = np.vstack([P, P[:1]])
    seg = np.hypot(*np.diff(Q, axis=0).T)
    s = np.concatenate([[0], np.cumsum(seg)])
    n = int(s[-1] // step)
    u = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(u, s, Q[:, 0]), np.interp(u, s, Q[:, 1])], 1), s[-1]

def smooth(P, k):
    for _ in range(k):
        P = (np.roll(P, 1, 0) + 2 * P + np.roll(P, -1, 0)) / 4
    return P

def run(src, style=None):
    rgb, style, lab, line, names, (segs, cls), g = build(src, style)
    W = rgb.shape[1]
    P, left = link(segs, maxgap=W * 0.12, cls=cls)
    P, tot = resample(P, g * 0.75)
    P = smooth(P, 6)
    P, tot = resample(P, 1.0 * W / 960.0)
    H = rgb.shape[0]
    ys, xs = np.nonzero(line)
    sel = np.random.default_rng(1).choice(len(xs), min(2500, len(xs)), replace=False)
    dmin = np.array([np.min(np.hypot(P[:, 0] - xs[i], P[:, 1] - ys[i])) for i in sel])
    cover = float((dmin < 4 * g).mean())
    rr = 3 * g
    plab = []
    for x, y in P:
        x0, x1 = int(max(0, x - rr)), int(min(W, x + rr + 1)); y0, y1 = int(max(0, y - rr)), int(min(H, y + rr + 1))
        mm = line[y0:y1, x0:x1]
        if mm.any():
            v = np.bincount(lab[y0:y1, x0:x1][mm], minlength=3); plab.append(int(v.argmax()))
        else:
            plab.append(-1)
    return dict(rgb=rgb, style=style, P=P, tot=tot, plab=plab, names=names, segs=len(segs), left=left, cover=cover, g=g)

if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    r = run(src, sys.argv[4] if len(sys.argv) > 4 else None)
    P = r['P']
    json.dump({'style': r['style'], 'W': r['rgb'].shape[1], 'H': r['rgb'].shape[0], 'len_px': r['tot'], 'path': np.round(P, 2).tolist(), 'lab': r['plab']}, open(out, 'w'))
    print(f"{os.path.basename(src)}: style={r['style']} segs={r['segs']} left={r['left']} len={r['tot']:.0f}px n={len(P)} cover={r['cover']:.3f}")
    if len(sys.argv) > 3:
        im = Image.fromarray(np.uint8(r['rgb'])).convert('RGB')
        im = Image.blend(im, Image.new('RGB', im.size, 'white'), 0.65)
        dr = ImageDraw.Draw(im)
        for i in range(len(P)):
            t = i / len(P)
            dr.line([tuple(P[i]), tuple(P[(i + 1) % len(P)])], fill=(int(255 * t), 0, int(255 * (1 - t))), width=2)
        dr.ellipse([P[0][0] - 5, P[0][1] - 5, P[0][0] + 5, P[0][1] + 5], outline=(0, 160, 0), width=2)
        im.save(sys.argv[3])
