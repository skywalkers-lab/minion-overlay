# 데이터 공급자

코드: `src/race/providers.ts`, `src/race/override.ts`, `src/race/clock.ts`, `src/studio/server/manual.ts`

```ts
interface RaceDataProvider {
  readonly kind: 'live' | 'manual' | 'timeline' | 'replay';
  readonly clock: TimeSource;          // 이 공급자의 시간 기준
  state(): CommonRaceState;            // 지금 상태. 부를 때만 계산한다
  dispose(): void;
}
```

| 공급자 | 데이터 | 시계 |
| --- | --- | --- |
| `LiveUdpProvider` | 게임 UDP + 덮어쓰기 | `TelemetryClock` |
| `ManualProvider` | 운영자가 넣은 값. 그 아래에 외부 프로그램 값 | `WallClock` |
| `ExternalProvider` | 다른 게임·도구가 보내는 JSON을 검사해 `ManualProvider`에 넘김 | 받은 쪽 시계 |
| `TimelineProvider`, `ReplayProvider` | 프로젝트와 시각 | `TimelineClock` |

실시간 그래픽 로직(`src/logic`)은 지금도 `RaceState`를 직접 읽는다. 공통 상태로 옮겨 쓰면 실측으로 맞춘 동작이 달라질 위험이 커서 바꾸지 않았다. `LiveUdpProvider`는 확인·편집 화면이 같은 형식으로 읽기 위한 것이다.

## 실시간 덮어쓰기 (Hybrid Override)

- **로스터 연결**: 순위·기록은 게임에서, 이름·팀·색·로고는 챔피언십에서. 번호(기본) 또는 이름으로 자동 연결하고, 안 맞으면 직접 잇는다.
- **값 고정**: 차마다 항목마다. 패킷이 새로 와도 덮이지 않고, 풀면 그 순간의 최신 게임 값으로 돌아간다. 세션이 바뀌면 값 고정만 버린다.
- 원본 `RaceState`는 고치지 않는다. 덮어쓸 것이 없으면 원본을 그대로 넘겨 예전과 같은 결과가 나온다.

API: `GET /api/live/override`, `POST /api/live/override/op` (`roster`, `match`, `link`, `set`, `release`, `session`, `clear`)

## 수동 모드

값마다 두 층이 있다: 외부 프로그램의 최신 값과 운영자가 정한 값. 운영자 값이 있으면 외부 값이 와도 덮지 않고, 풀면 외부의 최신 값(없으면 빈칸)으로 돌아간다.

`POST /api/manual/op`의 `op`: `write`(여러 칸, 하나라도 틀리면 모두 취소), `order`, `release`, `event`, `take`·`update`·`clear`(그래픽), `undo`, `redo`, `run`(경기 시계), `configure`(로스터·서킷·경기 정보), `reset`. 상태는 `GET /api/manual` 또는 WebSocket에서 `{"type":"view","view":"manual"}`을 보낸 뒤 오는 `{"type":"manual","view":…}`로 받는다.

기존 단축키와 `/debug/` 조작은 수동 모드에서도 같은 그래픽을 켜고 끈다.

## 외부 프로그램

`POST /api/race/external` (이 PC에서만, 머리글 `X-Minion: 1`, 수동 모드에서만)

```json
{ "session": { "currentLap": 12, "totalLaps": 30, "flag": "none" },
  "drivers": [ { "number": 14, "position": 1, "lastLap": 92345, "tyre": "S" },
               { "code": "AST", "interval": 842 } ] }
```

차는 `id`(entryId), `number`, `code` 중 하나로 가리킨다. 시간은 ms. 모르는 차·항목과 범위 밖 값은 쓰지 않고, 무엇을 버렸는지 응답의 `ignored`에 적는다.
