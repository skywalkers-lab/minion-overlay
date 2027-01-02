# 공통 경기 상태 (Race State)

코드: `src/race/` (`values.ts`, `fields.ts`, `roster.ts`, `store.ts`, `derive.ts`)

## 값 하나 = Cell

```ts
interface Cell { v: number | string | boolean | null; s: ValueSource; t?: Flicks }
type ValueSource = 'live' | 'manual' | 'imported' | 'calculated' | 'interpolated' | 'unavailable';
```

- 없는 값은 `{ v: null, s: 'unavailable' }`이고 0과 다르다. 그래픽은 없는 값을 0으로 그리지 않고 그 칸을 비우거나 숨는다.
- `t`는 값을 적은 시각. 경기 시계(랩 시간, 남은 시간, 경기 시간)는 `t`부터 흐른다.

## 사람과 차

- `driverId`는 영구 ID(챔피언십 안에서 바뀌지 않음), `entryId`는 경기 하나의 출전 ID. 상태·이벤트·그래픽은 모두 `entryId`로 가리킨다.
- 이름 변경·팀 이적은 드라이버를, 리저브 출전·번호 변경은 출전 정보를 고친다. 순위가 바뀌어도 ID는 그대로다.
- 프로젝트와 수동 경기는 챔피언십의 사본(`RosterSnapshot`)을 갖는다. 나중에 챔피언십을 고쳐도 이미 만든 영상은 그대로다.
- 참가 대수는 100대까지. F1의 22대에 묶인 곳은 순위표 한 화면의 줄 수(22)뿐이고, 더 많으면 위에서부터 또는 비추는 차를 따라 보여 준다.

## 상태 (`CommonRaceState`)

`session`, `championship`, `circuit`, `participants`, `teams`, `driverStates`, `classification`, `laps`, `overtakes`, `pitStops`, `penalties`, `marshalZones`, `incidents`, `raceControl`, `focusedDriver`, `battleState`, `graphicVisibility`.
랩·섹터·타이어·트랙 위치·계기는 `driverStates` 한 곳에 있고 `lapTimesOf`, `sectorTimesOf`, `tyreStateOf`, `trackPositionOf`, `telemetryOf`로 묶어 읽는다 (같은 값을 두 곳에 두지 않는다).

`RaceStore`(사람이 적은 것·이벤트가 바꾼 것)에서 `deriveState`가 계산값을 채워 만든다.

## 계산 규칙

- **순위**는 숫자가 아니라 순서(`order`)로 저장한다. 그래서 겹치거나 빠진 순위가 생길 수 없다. 순위 숫자를 고치면 그 자리로 옮기고 나머지를 민다.
- **간격**은 기준을 고른다. `interval`이 기준이면 앞차와의 간격을 더해 선두와의 격차를, `gap`이 기준이면 격차를 빼서 간격을 만든다. 중간에 빈 차, 랩다운, 피트·리타이어가 끼면 그 뒤는 계산하지 않고 비운다.
- **랩타임**은 섹터 셋이 모두 있을 때만 더해서 만든다. 개인 최고·세션 최고는 기록 이력에서 찾는다.
- **얻은 순위**(출발 순위 − 현재 순위)와 **추월 횟수**(추월 이벤트 수)는 다른 값이다.
- 손으로 적은 값은 계산값이 덮지 않는다.

항목 목록과 범위·표기·보간 가능 여부는 `src/race/fields.ts`가 유일한 기준이고, 편집 표와 검사와 키프레임이 모두 이것을 읽는다.
