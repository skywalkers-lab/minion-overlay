import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RundownDirector, DEFAULT_RUNDOWN, sanitizeRundown, type RundownEntry } from '../src/logic/rundown.ts';
import { topNoticePriority, TOP_NOTICE, type Queued } from '../src/logic/raceGraphics.ts';
import type { RaceState } from '../src/state/raceState.ts';

/** 런다운이 읽는 것만 채운 상태 */
function fake(t: number, o: { left?: number; dur?: number; lap?: number; total?: number; type?: number } = {}): RaceState {
  return {
    sessionUID: 1n, sessionTime: t, numActiveCars: 20,
    session: { sessionType: o.type ?? 5, totalLaps: o.total ?? 0, sessionDuration: o.dur ?? 1080, sessionTimeLeft: o.left ?? 1080 },
    cars: [{ index: 0, participant: { name: 'X' }, lap: { carPosition: 1, currentLapNum: o.lap ?? 1 } }],
  } as unknown as RaceState;
}

test('런다운: 남은 시간 알림은 문턱을 넘는 순간 한 번, 중간에 붙으면 지난 것은 건너뜀', () => {
  const d = new RundownDirector();
  const E = DEFAULT_RUNDOWN;
  // 예선 18분 세션에 남은 7분에 붙음 → 10분은 이미 지남
  d.update(fake(100, { left: 420 }), 'quali', E, 'auto');
  assert.equal(d.timeNotice(), null);
  d.update(fake(101, { left: 301 }), 'quali', E, 'auto');
  assert.equal(d.timeNotice(), null);
  d.update(fake(102, { left: 300 }), 'quali', E, 'auto');
  assert.equal(d.timeNotice()?.text, '5 MINUTES TO GO');
  assert.equal(d.timeNotice()?.laps, 5);
  d.update(fake(109.9, { left: 292 }), 'quali', E, 'auto');
  assert.ok(d.timeNotice());
  d.update(fake(110.1, { left: 290 }), 'quali', E, 'auto');
  assert.equal(d.timeNotice(), null, '8초 뒤 내려감');
  d.update(fake(111, { left: 289 }), 'quali', E, 'auto');
  d.update(fake(112, { left: 300 }), 'quali', E, 'auto'); // 시계가 뒤로 (플래시백) → 다시 띄우지 않음
  d.update(fake(113, { left: 299 }), 'quali', E, 'auto');
  assert.equal(d.timeNotice(), null);
  assert.deepEqual(d.diag.fired.map((f) => f.id), ['tn5']);
});

test('런다운: 레이스에는 기본 항목이 없고, 랩 항목은 그래픽을 켰다가 끈다', () => {
  const d = new RundownDirector();
  const E: RundownEntry[] = [
    ...DEFAULT_RUNDOWN,
    { id: 'st', on: true, graphic: 'speedTrap', when: 'lap', value: 5, durationSec: 10, practice: false, quali: false, race: true },
    { id: 'tm', on: true, graphic: 'towerMode', when: 'lapsLeft', value: 3, durationSec: 20, practice: false, quali: false, race: true, mode: 'currentTyre' },
  ];
  const r = (t: number, lap: number) => fake(t, { type: 15, lap, total: 10, left: 7000, dur: 7200 });
  assert.deepEqual(d.update(r(10, 4), 'race', E, 'auto'), []);
  assert.deepEqual(d.update(r(90, 5), 'race', E, 'auto'), [{ graphic: 'speedTrap', on: true }]);
  assert.deepEqual(d.update(r(101, 5), 'race', E, 'auto'), [{ graphic: 'speedTrap', on: false }]);
  assert.deepEqual(d.update(r(400, 8), 'race', E, 'auto'), [{ graphic: 'towerMode', mode: 'currentTyre' }]);
  // 20초 뒤 이전 모드로 (그 사이 운영자가 안 바꿨으면)
  assert.deepEqual(d.update(r(421, 8), 'race', E, 'currentTyre'), [{ graphic: 'towerMode', mode: 'auto' }]);
  assert.equal(d.timeNotice(), null);
});

test('런다운: 운영자 조작이 이긴다', () => {
  const d = new RundownDirector();
  const E: RundownEntry[] = [
    { id: 'a', on: true, graphic: 'trackMap', when: 'start', value: 30, durationSec: 15, practice: true, quali: true, race: true },
    { id: 'b', on: true, graphic: 'speedTrap', when: 'start', value: 60, durationSec: 15, practice: true, quali: true, race: true },
  ];
  d.update(fake(0), 'practice', E, 'auto');
  d.noteManual('trackMap', 10); // 운영자가 20초 전에 지도를 만졌다
  assert.deepEqual(d.update(fake(31), 'practice', E, 'auto'), []);
  assert.equal(d.diag.fired[0]?.skipped, 'manual');
  assert.deepEqual(d.update(fake(61), 'practice', E, 'auto'), [{ graphic: 'speedTrap', on: true }]);
  d.noteManual('speedTrap', 65); // 런다운이 켠 뒤 운영자가 다시 켬 → 끝날 때 끄지 않음
  assert.deepEqual(d.update(fake(77), 'practice', E, 'auto'), []);
});

test('런다운 설정 정리: 모르는 값은 버리고 없으면 기본값', () => {
  assert.equal(sanitizeRundown(undefined).length, DEFAULT_RUNDOWN.length);
  const s = sanitizeRundown([{ graphic: 'nope', when: 'lap' }, { id: 'x', graphic: 'towerMode', when: 'lap', value: 9999, durationSec: -5, race: true }, { id: 'x', graphic: 'trackMap', when: 'start', value: 1 }]);
  assert.equal(s.length, 2);
  assert.equal(s[0]!.value, 600);
  assert.equal(s[0]!.durationSec, 1);
  assert.equal(s[0]!.mode, 'currentTyre');
  assert.notEqual(s[1]!.id, 'x');
});

test('상단 알림 사다리: 레이스 상태 > 스튜어드 > 새 선두 > 경고 > 패스티스트 랩', () => {
  const q = (x: Partial<Queued> & { kind: Queued['kind'] }) => ({ carIndex: 0, due: 0, ...x }) as Queued;
  const sc = topNoticePriority(q({ kind: 'raceControl', label: 'RACE CONTROL', title: 'SAFETY CAR IN THIS LAP', detail: null, tab: null } as never));
  const drs = topNoticePriority(q({ kind: 'raceControl', label: 'RACE CONTROL', title: 'DRS ENABLED', detail: null, tab: null } as never));
  const pen = topNoticePriority(q({ kind: 'penalty', penalty: '5 SECOND TIME PENALTY', infringement: '' } as never));
  const lead = topNoticePriority(q({ kind: 'leader' }));
  const off = topNoticePriority(q({ kind: 'alert', alert: 'OFF TRACK' } as never));
  const ftlp = topNoticePriority(q({ kind: 'fastestLap', lapTime: 90 } as never));
  assert.ok(sc > pen && pen > lead && lead > TOP_NOTICE.lapsToGo && TOP_NOTICE.lapsToGo > off && off > ftlp && ftlp > drs);
});
