"""트랙 지도 이미지 → 정렬된 중심선(픽셀) + 섹터 색 라벨.
사용: python -I extract.py <png> <out.json> [debug.png]
"""
import sys, json, math
import numpy as np
from PIL import Image, ImageDraw

def load(path):
    im = Image.open(path).convert('RGBA')
    a = np.asarray(im).astype(float)
    al = a[..., 3:4] / 255.0
    rgb = a[..., :3] * al + 255.0 * (1 - al)
    return rgb

# 섹터 색 팔레트 (두 스타일)
PAL = {
    '2026': {'S1': (220, 20, 100), 'S2': (245, 195, 10), 'S3': (55, 150, 220)},
    '2025': {'S1': (235, 15, 15), 'S2': (10, 170, 225), 'S3': (250, 200, 10)},
}

def box_mean(m, r):
    """m(bool/float)의 (2r+1)^2 상자 평균 (적분 영상)."""
    f = m.astype(float)
    p = np.pad(f, r + 1, mode='edge')
    c = p.cumsum(0).cumsum(1)
    H, W = f.shape
    k = 2 * r + 1
    s = c[k:k + H, k:k + W] - c[0:H, k:k + W] - c[k:k + H, 0:W] + c[0:H, 0:W]
    return s / (k * k)

def classify(rgb, style):
    pal = PAL[style]
    names = list(pal)
    P = np.array([pal[n] for n in names], float)
    d = ((rgb[..., None, :] - P[None, None]) ** 2).sum(-1) ** 0.5
    lab = d.argmin(-1)
    ok = d.min(-1) < 70
    return lab, ok, names

def extract(path, style=None):
    rgb = load(path)
    H, W, _ = rgb.shape
    mx = rgb.max(2); mn = rgb.min(2)
    dark = mx < 70
    sat = (mx - mn > 90) & (mx > 120)
    if style is None:
        # 2026 스타일 = 분홍 S1이 있다
        lab26, ok26, _ = classify(rgb, '2026')
        lab25, ok25, _ = classify(rgb, '2025')
        style = '2026' if (ok26 & sat & (lab26 == 0)).sum() > (ok25 & sat & (lab25 == 0)).sum() * 0.8 and W < 1300 else '2025'
    lab, ok, names = classify(rgb, style)
    scale = W / 960.0
    r = max(3, int(round(5 * scale)))
    darkFrac = box_mean(dark, r)
    line = sat & ok & (darkFrac > 0.35)
    ys, xs = np.nonzero(line)
    # 격자 묶기
    g = max(2.0, 2.2 * scale)
    cells = {}
    for x, y, l in zip(xs, ys, lab[ys, xs]):
        k = (int(x // g), int(y // g))
        c = cells.setdefault(k, [0.0, 0.0, 0, [0, 0, 0]])
        c[0] += x; c[1] += y; c[2] += 1; c[3][l] += 1
    pts = np.array([[c[0] / c[2], c[1] / c[2]] for c in cells.values()])
    plab = np.array([int(np.argmax(c[3])) for c in cells.values()])
    return rgb, style, pts, plab, names, scale, line

def order(pts, scale):
    """방향 연속성을 우선하는 탐욕 경로. 반환: 순서 인덱스."""
    n = len(pts)
    vis = np.zeros(n, bool)
    # 시작: x 최소 점 (아무 데나)
    cur = int(np.argmin(pts[:, 0] + pts[:, 1] * 1e-3))
    path = [cur]; vis[cur] = True
    d0 = np.hypot(*(pts - pts[cur]).T)
    nb = np.argsort(d0)[1:6]
    dirv = pts[nb].mean(0) - pts[cur]
    dirv /= np.linalg.norm(dirv) + 1e-9
    step = 2.2 * scale
    while True:
        p = pts[cur]
        dv = pts - p
        dist = np.hypot(dv[:, 0], dv[:, 1])
        cosv = (dv @ dirv) / (dist + 1e-9)
        cand = (~vis) & (cosv > 0.3)
        best = None
        for R in (3.5 * step, 7 * step, 14 * step, 30 * step):
            m = cand & (dist < R)
            if m.any():
                cost = dist[m] * (1 + 3 * (1 - cosv[m]))
                best = np.nonzero(m)[0][np.argmin(cost)]
                break
        if best is None:
            break
        # 지나는 선분 근처 점 방문 처리 (선 두께)
        a, b = p, pts[best]
        ab = b - a; L2 = ab @ ab + 1e-9
        t = np.clip(((pts - a) @ ab) / L2, 0, 1)
        proj = a + t[:, None] * ab
        near = np.hypot(*(pts - proj).T) < 1.6 * step
        vis |= near
        vis[best] = True
        nd = b - a
        nd /= np.linalg.norm(nd) + 1e-9
        dirv = 0.6 * dirv + 0.4 * nd
        dirv /= np.linalg.norm(dirv) + 1e-9
        cur = int(best)
        path.append(cur)
    return path

def resample(P, n):
    seg = np.hypot(*np.diff(np.vstack([P, P[:1]]), axis=0).T)
    s = np.concatenate([[0], np.cumsum(seg)])
    tot = s[-1]
    u = np.linspace(0, tot, n, endpoint=False)
    Q = np.vstack([P, P[:1]])
    x = np.interp(u, s, Q[:, 0]); y = np.interp(u, s, Q[:, 1])
    return np.stack([x, y], 1), tot

if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    rgb, style, pts, plab, names, scale, line = extract(src)
    idx = order(pts, scale)
    P = pts[idx]; L = plab[idx]
    covered = len(set(idx))
    res = {'style': style, 'W': rgb.shape[1], 'H': rgb.shape[0], 'n_pts': len(pts), 'n_path': len(idx),
           'path': P.round(1).tolist(), 'lab': L.tolist(), 'names': names}
    json.dump(res, open(out, 'w'))
    gap = np.hypot(*(P[0] - P[-1]))
    print(f'{src}: style={style} pts={len(pts)} path={len(idx)} close-gap={gap:.1f}px')
    if len(sys.argv) > 3:
        im = Image.fromarray(np.uint8(rgb)).convert('RGB')
        im = Image.blend(im, Image.new('RGB', im.size, 'white'), 0.6)
        d = ImageDraw.Draw(im)
        for i in range(len(P) - 1):
            c = (int(255 * i / len(P)), 0, int(255 * (1 - i / len(P))))
            d.line([tuple(P[i]), tuple(P[i + 1])], fill=c, width=2)
        d.ellipse([P[0][0] - 5, P[0][1] - 5, P[0][0] + 5, P[0][1] + 5], outline='green', width=2)
        im.save(sys.argv[3])
