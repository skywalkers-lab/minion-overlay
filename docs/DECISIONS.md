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

## D8. 방송용 렌더러 (2026-12-05)
- 사용자 요청("디자인이 실제와 너무 다르다")으로 1단계에 방송 배치 렌더러를 추가. 디버그 렌더러는 그대로 둠.
- 배치·비율은 2026 라스베이거스 GP 녹화본과 사용자가 준 After Effects 템플릿을 참고. 템플릿 수치: 1920x1080, 행 간격 39px(상태 띠가 있으면 36px), 순위 교체 글라이드 22프레임.
- 서체: 템플릿은 Formula1 Display 계열을 쓰지만 공식 서체라 저장소에 넣지 않음. 무료 OFL 서체 Titillium Web을 `renderer/broadcast/fonts/`에 포함(OFL.txt 동봉). Northwell은 상용 라이선스라 사용하지 않음.
- 공식 F1 로고·팀 로고 대신 자체 워드마크와 팀 색 칩을 씀.
- 행의 현재 타이어 글자는 VM `row.tyre`로 내려 줌(간격 모드에서만). 렌더러는 판단하지 않음.

## D9. 원본에 가깝게 + 공식 에셋은 로컬에서 (2026-12-05)
- 사용자가 개인용이므로 원본처럼 만들어 달라고 요청. 공식 서체·로고는 저장소에 넣지 않고 `assets/local/`(gitignore) 또는 `--assets` 폴더에서 `/assets/*`로 제공. `npm run assets`가 사용자의 폴더를 훑어 정해진 이름으로 복사.
- 에셋이 없으면 무료 서체와 팀 색 칩으로 대체(렌더러가 로드 실패를 보고 판단, 서버 VM에는 teamKey만 추가).
- 60fps: 행 DOM을 차량별로 한 번만 만들고 글자·클래스만 갱신, 위치는 translate3d transform. VM 전송 빈도는 30Hz로 올림. 측정(Chromium headless): 5초간 60.2fps, 최대 프레임 간격 16.8ms.
