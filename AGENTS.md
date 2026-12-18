# AGENTS.md: AI 코딩 에이전트용 안내 (Codex, Claude 등 공용)

minion-overlay는 EA F1 25 (2026 시즌 팩)의 공식 UDP 텔레메트리를 받아 실제 F1 TV 중계처럼 보이는 오버레이를 그린다.
OBS 브라우저 소스(`/broadcast/`)와 플레이어용 인게임 창(`npm run ingame`, Electron) 두 가지로 보여 준다.
사용자는 한국어를 쓴다. 문서와 주석도 한국어로 쓴다.

## 먼저 읽을 문서
- `docs/ARCHITECTURE.md`: 층 구조와 데이터 흐름
- `docs/DECISIONS.md`: 지금까지 내린 결정과 이유 (D1~)
- `docs/SETUP.md`: 사용자 PC 적용 방법, 단축키
- `docs/PROGRESS.md`, `docs/ROADMAP.md`, `docs/KNOWN_ISSUES.md`, `CHANGELOG.md`

## 구조 (한 방향 흐름)
```
UDP 수신 → 파서 → 상태 → 로직(Director) → ViewModel(30Hz) → 렌더러
src/udp    src/parser  src/state  src/logic       src/viewmodel   renderer/
```
- `src/engine.ts`의 `OverlayEngine`이 묶는다. 운영자 조작은 `ControlMessage`(WebSocket `/ws`)로 들어온다. 서버 검증은 `src/server/server.ts`에 있다.
- 로직 시간은 모두 게임의 `sessionTime` 기준이다 (리플레이·일시정지에서도 화면과 맞게).
- 렌더러(`renderer/broadcast/broadcast.js`, `broadcast.css`)는 VM을 그리기만 한다. 계산 로직은 넣지 않는다. 애니메이션은 transform·opacity 위주로 한다.
- 새 그래픽을 추가하는 순서:
  1. `src/logic/<이름>.ts`에 Director를 만든다.
  2. `src/viewmodel/types.ts`에 VM 타입을 추가한다.
  3. `src/engine.ts`에서 연결한다.
  4. 운영자 조작이 필요하면 `server.ts` 검증, `renderer/debug` 버튼, `desktop/ingame.cjs` 단축키도 추가한다.
  5. 렌더러와 테스트를 쓴다.

## 명령
- `npm test`: node:test, 테스트는 `test/*.test.ts`
- `npx tsc --noEmit`: 타입 검사
- `npm start`: 라이브 UDP 20777, 서버 http://localhost:8080
- `npm run mock`: 가짜 레이스. `-- --quali`는 퀄리, `-- --from <초>`는 그 장면 약 5초 전부터 시작
- `npm run ingame`: 게임 위 투명 창 (서버 자동 실행)
- `npm run app`: 설정 앱 (카테고리별 로고·사진·글꼴·배치·옵션, 트레이, 오버레이 창). `npm run dist` → `dist/MINION-Overlay-<버전>.exe`
- 사용자 설정은 `src/settings.ts` (settings.json, 배치 `LAYOUT_GROUPS`, 모양 `OVERLAY_OPTIONS`). 새 그래픽 레이어를 만들면 `LAYOUT_GROUPS`에 넣는다.
- `npm run record` / `npm run replay`: `.f1rec` 녹화·재생
- `npm run assets -- "<폴더>"`: 사용자 PC의 공식 폰트·로고·사진을 `assets/local/`로 복사 (gitignore)

## 지켜야 할 규칙
- **공식 폰트·로고·드라이버 사진은 절대 커밋하지 않는다.** `assets/local/`(gitignore)에서만 읽는다. 없을 때는 무료 서체와 팀 색 칩으로 대체해야 한다.
- UDP 스펙 PDF와 중계 영상, 프레임 이미지도 커밋하지 않는다.
- 디자인과 모션은 실제 중계를 프레임 단위로 잰 값에 맞춘다. 사용자 PC의 `H:\F1 중계모음\clips\<NN_이름>\timeline.md`, `INDEX.md`가 기준이다. AE 렌더는 `H:\F1_font_and_logos\Renders\`에 있다.
  - 공통 등장: 원근 플립인 18f(300ms) + 강조색 하프톤이 6~12f에 식음 (`mix-blend-mode: screen`)
  - 공통 퇴장: 9~12f 페이드
- 화면 위쪽 가운데 슬롯(배너, LAPS TO GO, FASTEST LAP)은 서로 겹치지 않게 한다 (`raceGraphics.ts`의 `slotFreeAt`).
- 스펙이 직접 주지 않는 값은 추정값으로 표시한다.
- 테스트와 타입 검사를 통과한 뒤 커밋한다.

## 그래픽 목록 (구현됨)
| 범주 | 그래픽 |
| --- | --- |
| 타워 | 레이스·퀄리 모드, 탈락 구역, BATTLE FOR 1ST, 페널티 !, 등장·퇴장 |
| 퀄리 | 하단 랩 타이머, 섹터 플래그, 랩 결과 카드 |
| 레이스 배너 | NEW RACE LEADER (흉상 자동 크롭), FIA 페널티, LAPS TO GO, FASTEST LAP |
| 배틀 | 하단 배틀 카드 |
| 운영자 조작 | 팀 라디오, PIT WINDOW(자동 포함), FASTEST SECTORS |
| 온보드 | 라이브 속도 박스, 헤일로 HUD |
