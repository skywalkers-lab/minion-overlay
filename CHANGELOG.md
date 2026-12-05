# CHANGELOG

## 0.1.0 — 2026-12-05
- 레이스 그래픽: NEW RACE LEADER 배너(헤드샷 또는 차량 번호), FIA 페널티 배너(6초 뒤 FIA STEWARDS 두 줄 확장) + 타워 '!' 표시, N LAPS TO GO / FINAL LAP 태그, 타워 BATTLE FOR 1ST 모드(풀네임 바 + 큰 간격 칸).
- `npm run assets`가 Photos 폴더의 드라이버 헤드샷을 drivers/<성>.png로 복사. `npm run mock -- --from <초>`로 특정 장면부터 재생.
- Car Telemetry(6)·Car Telemetry 2(16, 2026 액티브 에어로·오버테이크) 파서, Car Status ERS 저장량.
- 라이브 스피드 박스(오른쪽 아래): 기준 차가 풀 스로틀 280km/h 이상 1초면 등장, 2.5초 뒤 이름 헤더, 브레이크에서 퇴장.
- 헤일로 HUD: 디버그 화면의 '온보드' 스위치로 켬. 속도·BOOST·OVERTAKE·mph·배터리, RECHARGE/BRAKE, DEPLOY/THROTTLE, ACTIVE AERO, 부팅 애니메이션. 위치는 `/broadcast/?halo=x,y,배율`.
- 퀄리 타워: LAP 대신 세션 시계(Q1 14:19), 1위 최고 랩·1위 대비 간격(0.001초)·Out Lap, Q1·Q2 탈락 구역(ELIMINATION ZONE 라벨, 순위 칸 짙은 빨강).
- 최고 섹터 플래그(타워 오른쪽 위): 세션 최고 섹터가 나오면 SECTOR N → 2초 뒤 기록·이름·차량 번호로 펼침, 6초 유지.
- 랩 결과 카드(하단): 1위·탈락 경계 근처·강조 차의 개인 최고 랩 뒤에 순위·이름·간격(GAP TO 16TH · 이름)·타이어·TAG Heuer 탭, 6초. 카드가 뜬 동안 랩 타이머 숨김.
- 퀄리파잉 하단 랩 타이머: 플라잉 랩 2초 뒤 등장, 최대 3칸(칸 이동 후 새 칸 플립인), 섹터 통과 시 누적 시간·차이·기준 랩, 랩 완료 시 순위 배지·TAG Heuer 탭 4초 유지, 무효 랩 흐리게. `npm run mock -- --quali`.
- 방송용 렌더러 `/broadcast/`: 녹화본·AE 템플릿 기준 배치, 상태 띠, 강조 행, 순위 교체 애니메이션. `/`는 방송용으로 이동.
- 공식 서체·팀 로고 로컬 에셋 지원(`npm run assets`, `--assets`), 없으면 무료 서체·색 칩. 방송 렌더러 60fps 구조로 재작성, VM 30Hz.
- VM 행에 간격 모드용 현재 타이어 글자(`tyre`) 추가.
- 1단계: UDP 수신, 2026 포맷 파서(6개 패킷), 레이스 상태, 타이밍 타워(7개 모드 + auto), 랩 카운터, 세션 상태 띠, 디버그 렌더러, Mock/녹화/재생, 테스트.
