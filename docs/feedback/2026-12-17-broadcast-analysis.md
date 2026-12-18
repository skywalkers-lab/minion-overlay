# 2026-12-17 중계 영상 심층 분석 → 트랙맵·순위표 띠

자료: 노트북 `H:\F1 중계모음\abudhabi\`(2026 아부다비, 프레임 662장·시트 23장·기준 35장), `australia\`(2025 호주, 781·27·15),
정리 문서 `H:\F1 중계모음\분석_2026-12-17.md`. 스틸은 키프레임만 디코드해서 0~4초 늦을 수 있다 (길이·타이밍은 못 잼).

## 실측 → 반영

| 그래픽 | 실제 중계 | 우리 (0.2.16) |
| --- | --- | --- |
| 트랙맵 위치 | x 1460–1845, y 190–445, F1 TV 로고 아래, 배경 없음 | `.tm-layer` 1460,190 385×255, 트랙을 상자에 맞춤 (`TrackMapVM.fit`, `upp`) |
| 트랙 선 | 두 줄 도로: 흰 4 + 어두운 가운데 2~3(#4F–#5E) + 흰 4 ≈ 10–11px, 바깥 1px 그림자 | lineStyle double, lineWidth 11 (흰 4 + #58 2.5 + 흰 4), 그림자 1px |
| 피트레인 | 안 그림 | showPit 기본 끔 |
| 결승선 | 약 8px 체커 | 트랙을 가로지르는 체커 띠 |
| 코너 번호 | 1~16 모두, 흰 Display Regular 대문자 9–10px, T1만 `TURN 1`(TURN 9 / 숫자 ≈14) | cornerSize 13, 1번만 TURN + 1.5배 숫자, 사용자가 확정한 코너만 (자동 후보는 showAutoCorners) |
| 차 점 | 지름 14–16, 팀 색, 테두리 = 팀 색·흰색 반반 1–2px, 20대 모두 | markerSize 15, `color-mix(team 50%, white)` 1.5px |
| 이름표 | 2~3명만, 검은 상자(#0B0A0D–#1A1A1F) 높이 24·세 글자 ≈80, 흰 Display Bold 대문자 17, 아래 팀 색 3px | labels priority(비추는 차·배틀·선두), 상자 #121117, 팀 색 밑줄 3px. 코너 번호·지도 밖 자리는 피함 |
| VSC/SC | 트랙 전체가 두 줄 노랑 #FFCE26–#F8CB4B, 가운데 #2C2000–#473700, 글자 배지 없음 | `.neutral-yellow` 전체 노랑, 배지는 적기만 |
| 국지 황색기 (2025) | 그 마샬 구간만 두 줄 노랑 #FCD229/#F5CB22, 가운데 #563F0A, 끝 반듯 | yellowZoneColor #fcd229, 가운데 #563f0a, butt cap, 빛 0, 위치 이름표 기본 끔 |
| 순위표 황색기 띠 | #EDCF27 40px + 아래 줄 `TRACK HAZARD` | 문구 선택 towerYellowText (기본 위치, `hazard` = 중계 문구) |
| VSC ENDING | 겨자색 #B69E1D | `.status.vscEnding .main` |
| GREEN FLAG (2025) | #2BA919 40px + 초록 `TRACK CLEAR` | 황색기 해제 뒤 4초 (길이는 추정), 띠 글자색 추정 |

설정 키 이름을 `options.trackStyle` → `options.trackMapStyle`로 바꿨다 (크기 단위가 지도 단위 → 화면 px로 바뀌어 예전 값은 읽지 않음).

## 비교 이미지
`f1-overlay/anim-compare/133-trackmap-before-after.png`, `134-trackmap-vsc-whole-track-yellow.png`, `135-tower-green-flag-track-clear.png` (목업 화면. 실제 프레임은 노트북에만 있음).

## 못 잰 것 / 다음
- 적기, 2026 국지 황색기 지도, 지도 등장·퇴장 모션 (아부다비 1905–1925초를 60fps로 뽑으면 잴 수 있음).
- 새로 찾은 그래픽: OFF TRACK 배너, 보라 섹터, PIT WINDOW(아부다비 크기), LIVE CHAMPIONSHIP, LAST LAP 비교, LAST 4 LAPS, REPLAY 헤더, DOTD 투표, DRS ENABLED, WEATHER ALERT, FINAL LAP.
- 순위표 모드: TYRE AGE (LAPS), POINTS, STARTING TYRES, SC/VSC 중 전체 이름, PIT STOPS 보라 스톱워치.
- 게임 화면 검증 안 함.
