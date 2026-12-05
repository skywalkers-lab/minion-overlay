# DECISIONS

## D1. 스택: Node 22 + TypeScript + tsx + ws (2026-12-05)
- UDP·WebSocket·정적 서버를 한 프로세스로 처리. 빌드 단계 없이 `tsx`로 실행.
- 렌더러는 브라우저(OBS 브라우저 소스)로 띄움.

## D2. 테스트: node:test (2026-12-05)
- vitest 설치가 npm 버그("reading 'edgesOut'")로 실패해 Node 내장 테스트 러너 사용. 의존성도 줄어듦.

## D3. 스펙 기준: F1 25 2026 Season Pack (Season 8), packetFormat 2026
- 다른 포맷 패킷은 파싱 오류로 셈(`parseErrors`). 스펙에 없는 필드는 만들지 않음.
- 패킷 크기가 스펙과 다르거나 파싱이 크기만큼 정확히 소비하지 않으면 오류 처리.

## D4. 타워 모드 자동 전환
- `auto`: 포메이션 랩(safetyCarStatus=3)에는 시작 타이어, 그 외에는 간격(interval).
- 수동 모드: interval, leader, currentTyre, startingTyres, gainedLost, pitStops, names.

## D5. 상태 띠 우선순위
레드 플래그 > 포메이션 랩 > 세이프티카(복귀 중/복귀 완료면 ENDING) > VSC > 황색기(섹터 표시).
- SC 복귀 이벤트가 2Hz Session 패킷보다 먼저 오므로, `returned` 단계를 두고 세션이 None을 보낼 때까지 ENDING 유지(깜빡임 방지).

## D6. 시작 타이어 출처
- 포메이션 랩/1랩 이하의 CarStatus로 먼저 추정 → SessionHistory 첫 스틴트가 오면 받은 값으로 덮어씀.

## D7. 디자인
- 방송 화면의 정보 구성만 참고하고, 공식 로고·그래픽·팀 엠블럼은 쓰지 않음. 팀 색은 자체 팔레트(`src/shared/teams.ts`).
