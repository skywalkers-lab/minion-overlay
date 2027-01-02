# 레이스 이벤트

코드: `src/race/events.ts` (데이터), `src/race/graphics/eventGraphics.ts` (함께 띄울 그래픽)

사건 하나를 등록하면 관련 데이터와 그래픽이 함께 바뀐다. 수동 모드는 누르는 순간, Studio는 타임라인의 그 시각에 적용된다.

```ts
interface RaceEvent {
  id: string; type: RaceEventType; t: Flicks; end: Flicks | null; seq: number;
  primary: EntryId | null; secondary: EntryId | null;   // 관련 드라이버, 대상 차량
  cause: string; effects: Partial<Record<EffectKey, boolean>>;  // 무엇을 바꿀지 켜고 끄기
  data: EventData; source: { kind: 'manual' | 'auto' | 'imported' | 'live'; ref?: string }; note: string;
}
```

26종: 추월, 순위 변경, 순위 반환, 피트 진입·정차·출발, 타이어 교체, 리타이어, 패스티스트 랩, 트랙 리밋, 조사, 경고, 페널티, 옐로·더블 옐로·그린 플래그, 세이프티카, VSC, 레드 플래그, 재개, DRS 켜짐·꺼짐, 랩 변경, 드라이버 포커스, 레이스 종료, 사용자 이벤트.

## 규칙

- **추월만 추월로 센다.** 피트·리타이어·순위 반환·페널티·손으로 고친 순위는 순위를 바꾸지만 추월 횟수를 올리지 않는다.
- 추월 이벤트는 순위 바꾸기, 통계, 순위표 화살표, 기존 배틀 끝내기를 각각 켜고 끌 수 있다.
- 통계는 이벤트 목록에서 계산한다. 같은 이벤트를 다시 적용해도 한 번만 센다.
- **같은 시각의 순서**: 이어지던 사건의 끝 → 이벤트(종류별 `rank` → 등록 순서 → id) → 키프레임.
- 황색기는 마샬 구간(여러 개)·섹터로 정한다. 구간만으로 사고 지점을 만들어 내지 않고, 사용자가 위치를 찍은 경우에만 지도에 사고 표시를 한다.
- 페널티 시간은 결과에 더해질 뿐 순위를 바로 바꾸지 않는다.
- 끝이 있는 사건(황색기, SC, 조사 등)은 `end`에서 저절로 풀린다.
