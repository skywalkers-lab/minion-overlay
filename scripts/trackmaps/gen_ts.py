"""presets.json → src/logic/circuitPresetData.ts"""
import json, sys
src, out = sys.argv[1], sys.argv[2]
P = json.load(open(src))
r4 = lambda v: float(f'{v:.4f}')
lines = []
lines.append('/**')
lines.append(' * 공식 서킷 지도(H:\\trackmaps, F1 공식 그래픽)에서 읽은 기본 코너 데이터. scripts/trackmaps/ 의 도구가 만든다: 손으로 고치지 말 것.')
lines.append(' * 모든 위치는 출발선(지도 바둑판 = 섹터3→섹터1 색 바뀌는 곳)부터 진행 방향으로 잰 랩 비율 0~1.')
lines.append(' * corners: [번호, 정점, 진입, 탈출, 방향(L/R)]  zones: 직선 모드(2026 지도) 또는 DRS(2025 지도) 구간 [시작, 끝]')
lines.append(' * sectors: 지도의 섹터2·3 시작 (게임 값과 비교용)  speedTrap / markers: 스피드 트랩, 추월(감지·활성) 또는 DRS 감지 점')
lines.append(' * shape: 지도 중심선 256점 (1000 상자, x,y 번갈아). 배운 트랙과 출발선 차이를 맞출 때 쓴다')
lines.append(' */')
lines.append("export interface CircuitPresetData { map: string; rules: '2026' | '2025'; corners: [string, number, number, number, 'L' | 'R'][]; zones: [number, number][]; sectors: [number, number]; speedTrap: number | null; markers: number[]; shape: number[] }")
lines.append('')
lines.append('export const CIRCUIT_PRESETS: Record<number, CircuitPresetData> = {')
for tid in sorted(P, key=int):
    p = P[tid]
    cs = ', '.join(f"['{c['n']}', {r4(c['apex'])}, {r4(c['entry'])}, {r4(c['exit'])}, '{c['dir'][0]}']" for c in p['corners'])
    zs = ', '.join(f'[{r4(a)}, {r4(b)}]' for a, b in p['zones'])
    st = r4(p['speedTrap'][0]) if p['speedTrap'] else 'null'
    mk = ', '.join(str(r4(m)) for m in p['markers'])
    lines.append(f"  {tid}: {{ map: '{p['map']}', rules: '{p['style']}', sectors: [{r4(p['sectors'][0])}, {r4(p['sectors'][1])}], speedTrap: {st}, markers: [{mk}],")
    lines.append(f'    corners: [{cs}],')
    lines.append(f'    zones: [{zs}],')
    lines.append(f"    shape: [{','.join(str(v) for v in p['shape'])}] }},")
lines.append('};')
open(out, 'w', encoding='utf8', newline='\n').write('\n'.join(lines) + '\n')
print('wrote', out, len(P))
