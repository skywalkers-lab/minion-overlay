# MINION Studio 구조

기존 중계 오버레이의 렌더러를 그대로 쓰고, 그 앞의 **데이터를 만드는 쪽**과 **시간을 정하는 쪽**만 바꿔 끼운다.

```
                       ┌ 실시간  UDP → RaceState → (덮어쓰기) → src/logic Director ─┐
운영 모드 (OverlayEngine) ├ 수동    ManualSession → CommonRaceState → OverlayBuilder ──┼→ OverlayVM → renderer/broadcast
                       └ Studio  Project + 시각 → 평가 → CommonRaceState → OverlayBuilder ┘
```

## 운영 모드

| | 데이터 공급자 | 시간 기준 | 방송 화면 |
| --- | --- | --- | --- |
| Live | `LiveUdpProvider` (+ 덮어쓰기) | 게임 `sessionTime` | `/broadcast/` |
| Manual | `ManualProvider` (+ 외부 프로그램) | 실제 시간 (`WallClock`) | `/broadcast/` (주소 같음) |
| Studio | `TimelineProvider`, `ReplayProvider` | 타임라인 시각 (`TimelineClock`) | 편집 창의 미리보기, 내보내기 |

- 마지막 모드는 `<studio 폴더>/state.json`에 저장되고 `npm start`(앱)에서만 이어 간다. 파일이 없으면 Live라서, 지금까지 쓰던 사람은 아무것도 달라지지 않는다. `mock`·`replay`는 늘 Live.
- 모드를 바꾸면 `OverlayEngine.setMode`가 상태·Director·대기열·관전 차·운영자 조작을 모두 새로 만들고 이전 공급자를 `dispose`한다. 방송 화면은 `{"type":"mode"}`를 받으면 페이지를 새로 읽어 타이머·애니메이션까지 비운다. UDP 소켓과 UDP 전달은 계속 살아 있다.
- 수동 모드는 타이머를 만들지 않는다. 그래픽과 사건의 끝은 View Model을 만들 때 시각을 보고 정한다.

## 폴더

| 위치 | 내용 |
| --- | --- |
| `src/race/` | 공통 경기 상태, 이벤트, 공급자, 그래픽 등록 목록, VM 만들기. Node 없이 브라우저에서도 돈다 |
| `src/studio/server/` | 모드·수동·챔피언십·프로젝트 API |
| `src/studio/ui/` | 편집 창의 화면 (TypeScript, 틀 없이 DOM). `npm run typecheck`가 `tsconfig.ui.json`으로 따로 검사한다 |
| `renderer/studio/` | 편집 창의 HTML·CSS |
| `scripts/studio-bundle.mjs` | 화면 코드를 브라우저용 파일로 묶는 곳. 개발 서버와 `npm run build:server`가 같이 쓴다 |
| `renderer/broadcast/` | 기존 방송 렌더러. Studio용 고리(`window.MINION_STUDIO`)는 없으면 아무 일도 하지 않는다 |

저장 폴더(`--studio-dir`, 기본은 에셋 폴더 옆의 `studio`): `state.json`, `manual.json`(수동 모드 경기), `live.json`(실시간 덮어쓰기), `championships/`, `assets/`(가져온 그림), `trash/`. 개인 에셋 폴더와 나눈 이유는 설정 창의 '에셋 묶음 내보내기'에 리그 자료가 섞이지 않게 하려는 것이다.

## 렌더러에 생긴 것

- `vm.layers`: 요소마다 옮김·크기·투명도. 설정 창의 배치 위에 얹는다. 없으면 예전과 같다.
- `vm.texts`, `vm.images`, `vm.replay`, `vm.transition`: 수동·Studio에서만 온다.
- `window.MINION_ASSETS`: 팀 키·이름 → 그림 주소 표. 없으면 예전처럼 `/assets/`에서 찾는다.
- `gauge.missing`: 값이 없는 계기 칸을 0 대신 빈칸으로 그린다.

## API 보호

쓰기와 개인 자료 읽기는 이 PC에서 온 요청만 받는다: 접속 주소가 loopback이고, Host가 `localhost`/`127.0.0.1`이고(DNS rebinding 막기), 쓰기는 `X-Minion: 1` 머리글이 있어야 한다. 가져온 그림(`/studio/assets/<해시>`)만 다른 기기의 미리보기를 위해 열려 있고 SVG는 스크립트가 돌지 않게 내보낸다.
