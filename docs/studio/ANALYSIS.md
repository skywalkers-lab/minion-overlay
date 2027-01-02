# 기존 구조 분석 (Phase 0, v0.2.27 기준)

MINION Studio를 얹기 전에 조사한 내용. 코드 위치는 그때의 것이다.

## 실행 구조

- Node 22 + TypeScript(ESM, `tsx`로 바로 실행), 런타임 의존성은 `ws` 하나. 프레임워크 없음.
- `src/main.ts` 명령: `live`(게임 UDP), `record`, `mock`, `replay`. 모두 같은 `OverlayEngine` + `startServer`(HTTP·WebSocket 8080).
- 데스크톱 앱(`desktop/app.cjs`, Electron 45)은 서버를 자식 프로세스로 띄우고 설정 창과 투명 오버레이 창을 연다. 배포판은 esbuild로 서버를 `app-dist/server.mjs` 한 파일로 묶어 portable exe에 넣는다.
- 화면은 모두 브라우저 페이지: `/broadcast/`(방송·OBS), `/debug/`(운영), `/settings/`(설정), `/tracker/`(전체 지도).

## 데이터 흐름

```
UDP 소켓 → 파서 → RaceState → 그래픽 로직(Director) → OverlayVM(30Hz) → /ws → 방송 렌더러(DOM)
src/udp    src/parser src/state  src/logic              src/viewmodel         renderer/broadcast
```

- 전역 상태는 엔진의 `RaceState` 하나. 차는 게임의 배열 번호(0–23)로 구분한다. 이름·팀은 `src/shared`의 고정 표와 게임이 준 이름에서 만든다.
- 로직의 시간은 게임 `sessionTime`, 렌더러의 시간은 브라우저 실제 시간이다.
- 설정은 에셋 폴더의 `settings.json` 하나. `sanitizeSettings`가 모르는 키를 버린다. 개인 에셋(로고·사진·글꼴)은 `assets/local`(앱은 `%APPDATA%\MINION Overlay\assets`), 배운 서킷은 `circuits/<trackId>.json`.
- Replay는 UDP 패킷 녹화(`.f1rec`)를 다시 흘리는 기능뿐이다. 영상·되감기·시점 이동은 없다.

## 그래픽별 UDP 의존

`참` = Participants(이름·번호·팀), `랩` = LapData, `상태` = CarStatus, `계기` = CarTelemetry·CarTelemetry2, `위치` = Motion, `이력` = SessionHistory, `세션` = Session, `사건` = Event.

| 그래픽 (로직) | 쓰는 패킷 | 비고 |
| --- | --- | --- |
| 순위표·퀄리 순위표 (`tower.ts`, `quali.ts`) | 참·랩·상태·이력·세션·사건 | SC·깃발 띠, 모드 순환, 배틀 행 포함 |
| 챔피언십 표·카드 (`championTower.ts`, `championship.ts`) | 참·랩·세션 + 설정의 점수표 | |
| 하단 랩 타이머 (`lapTimer.ts`) | 참·랩·이력·상태·세션 | 표시 시점은 중요도 점수로 정함 |
| 결과 카드·최고 섹터 (`qualiGraphics.ts`) | 참·랩·이력·상태·세션 | |
| 직전 랩 비교 (`lastLap.ts`), 섹터 최고 (`fastestSectors.ts`) | 참·랩·이력·상태·세션 | |
| 배너: 선두·페널티·경고·조사·레이스 컨트롤·패스티스트 랩 (`raceGraphics.ts`) | 참·랩·세션·사건 | 사건 패킷이 방아쇠 |
| 배틀 카드·배터리 배틀·배틀 예고·LAPS TO GO (`raceGraphics.ts`) | 참·랩·상태·계기·세션 | |
| 라이브 스피드·헤일로 (`onboard.ts`) | 참·랩·상태·계기·이력·세션 | |
| 스피드 트랩 (`speedTrap.ts`) | 참·사건(SPTP)·세션 | |
| 드라이버 소개 (`driverId.ts`) | 참·랩·상태·세션 | |
| 피트 타이머·피트 윈도·SC 피트 손실 | 참·랩·상태·세션 | |
| 트랙맵·코너 번호 (`trackMap.ts`, `trackSituation.ts`) | 위치·참·랩·세션·사건 | 트랙 모양은 달리면서 배워 파일에 저장 |
| 세션 정보 (`sessionInfo.ts`) | 세션 | |
| 팀 라디오 (`teamRadio.ts`) | 참 | 문장은 운영자가 입력 |

렌더러는 어느 그래픽도 패킷을 보지 않는다. `OverlayVM`만 그린다. 그래서 **VM을 만드는 쪽만 바꾸면 모든 그래픽을 다시 쓸 수 있다.** Studio는 새 그래픽을 만들지 않고 이 사실에 기댄다.

## 다시 쓰는 그래픽과 아직 없는 그래픽

이미 있는 것 38개(등록 목록 `src/race/graphics/registry.ts`, 목록은 [GRAPHICS.md](GRAPHICS.md)).
Studio용으로 새로 넣은 것 3개: 사용자 글자, 사용자 그림, REPLAY 표시(모양은 추정).
아직 없는 것 9개: 작은 순위표, 드라이버 프로필, 드라이버 비교, 팀메이트 비교, 격차 변화, 타이어 전략, 추월 통계, 스타팅 그리드, 레이스 결과. 실제 중계 장면이 있어야 기준에 맞게 만들 수 있어 라이브러리에 '준비 중'으로만 보인다.

## 실제 시간에 기대는 곳 (렌더러)

결정론적 렌더링을 하려면 모두 바깥 시계로 바꿔야 한다.

| 방식 | 곳 |
| --- | --- |
| CSS 애니메이션·전환 | 거의 모든 그래픽의 등장·퇴장, 행 이동. 끝없이 도는 것: LAPS TO GO 훑기, 팀 라디오 파형, 배틀 예고 사선, 스피드 트랩 띠, 지도 표시 |
| `setTimeout` | 단계 전환 약 40곳 (순위표 등장 단계, 랩 타이머 퇴장, 소개 자막의 번호 → 스토리, 팀 라디오, 사라진 요소 지우기) |
| `setInterval` | 팀 라디오 글자 타자(60Hz), 끊김 감지 |
| `performance.now()` 비교 | 배틀 단계, 순위 화살표 3초, SC 이름 전환, 모드 전환 |
| `requestAnimationFrame` | 지도 그리기, 움직이는 배경, 글자 폭 맞추기 |
| `element.animate`, `animationend` | 피트 타이머, 순위 숫자 굴림 |
| `Math.random` | 팀 라디오 파형 |
| 이미지·글꼴 읽기 | 로고·사진·헤일로 조각이 있는지에 따라 모양이 달라짐 |

## 회귀 기준

- 시작할 때: 테스트 218개 통과, `tsc --noEmit` 통과. `npm audit` 9건(중간 7, 높음 2)은 원래 있던 것으로 모두 개발용 의존성이다.
- 실시간 출력 비교: Mock 레이스·퀄리·연습 전체(VM 20,784개)의 해시가 이전 판과 같은지 본다.
- 실시간 화면 비교: 같은 VM 순서를 이전 렌더러와 새 렌더러에 넣고 단계마다 DOM이 같은지 본다 (Chromium, 가짜 시계, 레이스 세 구간과 퀄리 한 구간 5,004단계, 차이 0).

## 조사하다 찾은 기존 문제 (이번 변경과 무관, 고치지 않음)

- 설정 창에서 순위표 크기를 100%가 아니게 저장해 두면, 페이지를 처음 열 때 기준점이 어긋나 최대 92×44px × (1−배율)만큼 밀려 보일 수 있다 (`applyLayout`이 숨어 있는 `#tower`의 offsetLeft를 0으로 읽음). 설정을 다시 저장하면 제자리로 온다. 코드로만 확인했고 화면으로 재지는 않았다.
