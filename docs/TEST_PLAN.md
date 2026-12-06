# TEST_PLAN

## 자동 (`npm test`)
| 파일 | 확인 내용 |
| --- | --- |
| `test/parser.test.ts` | 인코더↔파서 왕복, 크기/포맷 오류, 미사용 패킷 무시 |
| `test/tower.test.ts` | 정렬, 간격·랩다운, OUT/DSQ/NC, 모드 auto 전환, 상태 띠 우선순위, SC ENDING 유지 |
| `test/mock-scenario.test.ts` | Mock 레이스 전체를 엔진에 흘려 단계별 상태(포메이션, SC, 피트, 리타이어, 황색기, 체커) 확인 |
| `test/server.test.ts` | 제어 메시지 검증, WebSocket으로 VM 수신 |

## 수동
- 레이스 장면: `npm run mock -- --from 676`(페널티), `--from 737`(새 선두), `--from 943`(3 LAPS TO GO), `--from 590`(배틀).
- 디버그 화면에서 강조 드라이버 선택 → 방송 화면 오른쪽 아래 LIVE SPEED가 직선에서 뜨고 이름으로 바뀜. '온보드' 체크 → 헤일로 HUD 부팅(링 깜빡임→원판→숫자→양옆 패널).
- 같은 mock에서: 타워 Q1 시계·Out Lap·탈락 구역 라벨, 상단 SECTOR 플래그 펼침, 하단 결과 카드(TAG Heuer 탭 0.85초 뒤) 동안 랩 타이머 숨김.
- `npm run mock -- --quali --speed 2` → `/broadcast/`: 하단 랩 타이머 등장(플립인·하프톤), 3칸 이동, 섹터 색·차이·기준 랩, 랩 완료 배지·TAG Heuer 탭(로컬 에셋), 4초 뒤 퇴장, COLAPINTO 무효 랩 흐림.
1. `npm start` 실행 후 다른 터미널에서 `npm run mock -- --udp --speed 20`.
2. `http://localhost:8080/debug/`에서 포메이션 시작 타이어 → 간격 → SC/ENDING → 피트 → OUT → 황색기 섹터 순서 확인.
3. 모드 버튼, 하이라이트 동작 확인. `?overlay`로 투명 배경 확인.
4. 실제 게임: UDP 켜고 레이스 진입, `parseErrors`가 0인지 디버그 패널에서 확인. `--record`로 녹화해 재생 확인.
