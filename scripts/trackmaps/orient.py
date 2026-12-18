"""중심선 JSON → 진행 방향·출발선 맞춘 경로 + 섹터 경계 비율."""
import json, sys
import numpy as np

def mode_smooth(lab, k=15):
    n = len(lab); out = list(lab)
    L = np.array(lab)
    for i in range(n):
        w = L[[(i + j) % n for j in range(-k, k + 1)]]
        w = w[w >= 0]
        out[i] = int(np.bincount(w, minlength=3).argmax()) if len(w) else -1
    return out

def runs(lab):
    """순환 라벨 → [(라벨, 시작, 끝)] (-1은 앞 라벨에 붙임)."""
    n = len(lab)
    L = list(lab)
    # -1 채우기
    first = next(i for i in range(n) if L[i] >= 0)
    for k in range(n):
        i = (first + k) % n
        if L[i] < 0: L[i] = L[i - 1]
    out = []
    i0 = next(i for i in range(n) if L[i] != L[i - 1]) if len(set(L)) > 1 else 0
    cur = L[i0]; s = i0
    for k in range(1, n + 1):
        i = (i0 + k) % n
        if k == n or L[i] != cur:
            out.append((cur, s, (i - 1) % n)); cur = L[i]; s = i
    return out

def orient(path, lab, minrun=0.03):
    P = np.array(path); n = len(P)
    lab = mode_smooth(lab, 10)
    rs = runs(lab)
    # 짧은 run 합치기 (표식 색 섞임)
    rs = [r for r in rs if ((r[2] - r[1]) % n + 1) >= n * minrun]
    seq = [r[0] for r in rs]
    # 연속 같은 라벨 합치기
    merged = []
    for r in rs:
        if merged and merged[-1][0] == r[0]: merged[-1] = (r[0], merged[-1][1], r[2])
        else: merged.append(r)
    if len(merged) > 1 and merged[0][0] == merged[-1][0]:
        merged[0] = (merged[0][0], merged[-1][1], merged[0][2]); merged.pop()
    seq = [r[0] for r in merged]
    if len(merged) != 3 or sorted(seq) != [0, 1, 2]:
        raise ValueError(f'sector runs {seq}')
    # S1 다음이 S2면 정방향
    i1 = seq.index(0)
    fwd = seq[(i1 + 1) % 3] == 1
    def mid_gap(a_end, b_start):
        # a 끝과 b 시작 사이 가운데 (순환)
        gap = (b_start - a_end) % n
        return (a_end + gap / 2) % n
    R = {r[0]: r for r in merged}
    if fwd:
        start = mid_gap(R[2][2], R[0][1]); s2 = mid_gap(R[0][2], R[1][1]); s3 = mid_gap(R[1][2], R[2][1])
    else:
        # 역방향: 경로를 뒤집어 생각. 정방향 기준 S3 끝 = 역순 S3 시작
        start = mid_gap(R[0][2], R[2][1]); s2 = mid_gap(R[1][2], R[0][1]); s3 = mid_gap(R[2][2], R[1][1])
    def frac(i):
        f = ((i - start) % n) / n
        return f if fwd else (1 - f) % 1
    return dict(fwd=fwd, start=start, s2=frac(s2), s3=frac(s3), n=n)

def reorder(path, o):
    """출발선이 0, 진행 방향으로 정렬한 경로."""
    P = np.array(path); n = len(P)
    i0 = int(round(o['start'])) % n
    Q = np.roll(P, -i0, 0)
    if not o['fwd']:
        Q = np.vstack([Q[:1], Q[1:][::-1]])
    return Q

if __name__ == '__main__':
    d = json.load(open(sys.argv[1]))
    o = orient(d['path'], d['lab'])
    print(o)
