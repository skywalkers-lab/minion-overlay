# 공식 서킷 지도 → 기본 코너 데이터

F1 공식 서킷 그림(코너 번호, 섹터 색, 직선 모드/DRS 점선)을 읽어 `src/logic/circuitPresetData.ts`를 만든다.
지도 그림은 저장소에 넣지 않는다 (사용자 PC `H:\trackmaps`).

## 순서

```
set TRACKMAPS=H:/trackmaps
python -I scripts/trackmaps/process.py melbourne suzuka ...   # 중심선 따라가기 + 번호 원 찾기 → .trackmaps-work/out, dbg
python -I scripts/trackmaps/finalize.py                       # overrides.py 보정 적용 → .trackmaps-work/presets.json, dbg/final-*.png
python -I scripts/trackmaps/gen_ts.py .trackmaps-work/presets.json src/logic/circuitPresetData.ts
```

필요한 것: Python 3, numpy, Pillow.

## 어떻게 읽나

- 중심선: 트랙(검은 띠) 안쪽의 섹터 색 줄 픽셀을 격자로 묶고, 색별로 이어 조각을 만든 뒤(교차로는 끊음) 끝점끼리 방향·색이 맞게 이어 한 바퀴.
- 출발선과 방향: 섹터3 색 → 섹터1 색으로 바뀌는 곳이 출발선, 섹터1 → 2 → 3 순서가 진행 방향.
  - 2026 지도(960px): 섹터1 분홍, 2 노랑, 3 파랑 / 2025 지도(1542px): 섹터1 빨강, 2 파랑, 3 노랑.
- 코너: 번호 원(2026 = 회색 테두리 원, 2025 = 검은 원)을 찾아 가장 가까운 중심선 점에 내린다.
  잘못 잡힌 원·빠진 번호·5A 같은 이름은 `overrides.py`에 손으로 적는다 (그림을 눈으로 확인한 값).
  번호 순서가 주행 순서와 어긋나면 앞뒤 코너 사이로 다시 내린다.
- 방향: 내린 점 앞뒤의 진행 방향 변화 부호. 진입·탈출: 곡률이 봉우리의 25% 아래로 떨어지는 곳 (이웃 코너까지 절반, 최대 1.5% 랩).
- 직선 모드(2026)·DRS(2025) 구간: 트랙 밖 점선 픽셀을 중심선에 내려 묶음.

## 확인

- `.trackmaps-work/dbg/final-<지도>.png`: 지도 위에 읽은 코너(빨강 번호), 방향(주황 오른쪽, 파랑 왼쪽), 구간(초록)을 다시 그린 것.
- 스즈카·상하이 배운 트랙(`test/fixtures`)과 맞춰 보면 출발선 차이 +11m / −39m, 코너 방향 34개 모두 실제 곡률과 같다 (`test/circuitPresets.test.ts`).
