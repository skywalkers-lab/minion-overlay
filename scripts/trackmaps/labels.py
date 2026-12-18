"""코너 번호 원 찾기. find(rgb, style) → [(x, y, r, score)]"""
import numpy as np

def fftconv(img, ker):
    H, W = img.shape; h, w = ker.shape
    sh = (H + h, W + w)
    F = np.fft.rfft2(img, sh) * np.fft.rfft2(ker, sh)
    out = np.fft.irfft2(F, sh)
    return out[h // 2:h // 2 + H, w // 2:w // 2 + W]

def annulus(R, r0, r1):
    n = int(np.ceil(R)) * 2 + 1
    yy, xx = np.mgrid[:n, :n] - n // 2
    rr = np.hypot(xx, yy)
    m = (rr >= r0) & (rr <= r1)
    return m.astype(float) / max(1, m.sum())

def find(rgb, style, radii):
    g = rgb.mean(2)
    if style == '2026':
        dk = np.clip((235 - g) / 140, 0, 1)
    else:
        dk = (rgb.max(2) < 70).astype(float)
    best = None
    for R in radii:
        Rb = R + 8
        if style == '2026':
            ring = fftconv(dk, annulus(Rb, R - 1.2, R + 1.2)[::-1, ::-1])
            out = fftconv(dk, annulus(Rb, R + 3, R + 6))
            inn = fftconv(dk, annulus(Rb, R - 4, R - 2.5))
            S = ring - 0.4 * out - 0.3 * inn
        else:
            ring = fftconv(dk, annulus(Rb, R * 0.7, R * 0.98))
            out = fftconv(dk, annulus(Rb, R + 3, R + 7))
            S = ring - out
        if best is None: best = (S, np.full(S.shape, R, float))
        else:
            m = S > best[0]
            best[0][m] = S[m]; best[1][m] = R
    S, RR = best
    # NMS
    H, W = S.shape
    pts = []
    flat = np.argsort(S.ravel())[::-1]
    taken = np.zeros_like(S, bool)
    thr = 0.2 if style == '2026' else 0.55
    for idx in flat[:400000]:
        v = S.ravel()[idx]
        if v < thr: break
        y, x = divmod(idx, W)
        if taken[y, x]: continue
        R = RR[y, x]
        pts.append((float(x), float(y), float(R), float(v)))
        rr = int(R * 1.6)
        taken[max(0, y - rr):y + rr + 1, max(0, x - rr):x + rr + 1] = True
    return pts
