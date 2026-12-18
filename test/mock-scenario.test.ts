import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockRace } from '../src/mock/scenario.ts';
import { parsePacket } from '../src/parser/packets.ts';
import { applyPacket, createRaceState } from '../src/state/raceState.ts';
import { buildTower, defaultTowerControls } from '../src/logic/tower.ts';
import type { StatusKind } from '../src/viewmodel/types.ts';

test('Mock 레이스 전체를 파이프라인에 통과시키면 시나리오 상태가 순서대로 나타난다', () => {
  const state = createRaceState();
  const seenStatus: (StatusKind | 'none')[] = [];
  const seenModes = new Set<string>();
  let sawOut = false;
  let sawPit = false;
  let maxLap = 0;
  let packets = 0;

  for (const { data } of generateMockRace()) {
    const parsed = parsePacket(data); // 크기/포맷이 명세와 다르면 여기서 예외
    if (!parsed) continue;
    applyPacket(state, parsed);
    packets++;
    if (parsed.kind !== 'lapData') continue;
    const tower = buildTower(state, defaultTowerControls);
    const kind = tower.status?.kind ?? 'none';
    if (seenStatus[seenStatus.length - 1] !== kind) seenStatus.push(kind);
    seenModes.add(tower.mode);
    if (tower.rows.some((r) => r.out && r.code === 'BEA')) sawOut = true;
    if (tower.rows.some((r) => r.inPit)) sawPit = true;
    maxLap = Math.max(maxLap, tower.lap?.current ?? 0);
    assert.equal(tower.rows.length, 22);
    // 순위는 1..22 연속
    assert.deepEqual(tower.rows.map((r) => r.position), Array.from({ length: 22 }, (_, i) => i + 1));
  }

  assert.ok(packets > 1000);
  assert.deepEqual(seenStatus, ['formationLap', 'none', 'safetyCar', 'safetyCarEnding', 'none', 'yellowFlag', 'none']);
  assert.deepEqual([...seenModes].sort(), ['currentTyre', 'gainedLost', 'interval', 'leader', 'names', 'pitStops', 'startingTyres']); // 그린 중 INTERVAL·LEADER·G/L·타이어 순환, 세이프티카 중 names → pitStops → gainedLost 순환
  assert.ok(sawOut, '리타이어 차량이 OUT으로 표시되어야 함');
  assert.ok(sawPit, '피트 중인 차량이 있어야 함');
  assert.equal(maxLap, 12);
  assert.equal(state.events.some((e) => e.event.code === 'RCWN'), true);

  // 끝난 뒤: 시작 타이어는 Session History 기준(received), 피트 스톱 3대
  const st = buildTower(state, { mode: 'startingTyres', highlightCarIndex: null });
  const ant = st.rows.find((r) => r.code === 'ANT');
  assert.deepEqual(ant?.value, { kind: 'tyre', letter: 'M', label: 'MEDIUM', ageLaps: null, estimated: false });
  const ps = buildTower(state, { mode: 'pitStops', highlightCarIndex: null });
  assert.equal(ps.rows.filter((r) => r.value.kind === 'count' && r.value.count === 1).length, 3);
});

test('Mock은 결정적이다 (같은 seed → 같은 바이트)', () => {
  const take = (seed: number) => {
    const out: Buffer[] = [];
    for (const p of generateMockRace({ seed, totalLaps: 2 })) out.push(p.data);
    return Buffer.concat(out);
  };
  assert.ok(take(3).equals(take(3)));
  assert.ok(!take(3).equals(take(4)));
});
