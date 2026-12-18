import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockRace } from '../src/mock/scenario.ts';
import { OverlayEngine } from '../src/engine.ts';
import { infringementText, penaltyText } from '../src/logic/raceGraphics.ts';
import type { OverlayVM } from '../src/viewmodel/types.ts';

const frames: { t: number; vm: OverlayVM }[] = [];
{
  const e = new OverlayEngine();
  for (const p of generateMockRace()) {
    e.ingest(p.data);
    if (p.t % 500 === 0) frames.push({ t: p.t / 1000, vm: e.viewModel() });
  }
}

test('페널티 문구', () => {
  assert.equal(penaltyText(4, 10), '10 SECOND TIME PENALTY');
  assert.equal(penaltyText(0, 0), 'DRIVE THROUGH PENALTY');
  assert.equal(penaltyText(5, 0), null); // 경고는 배너 없음
  assert.equal(infringementText(7), 'LEAVING THE TRACK AND GAINING AN ADVANTAGE');
});

test('FIA 페널티 배너: 짧은 배너 6초 → 두 줄 확장, 타워 해당 행에 !', () => {
  const pen = frames.filter((f) => f.vm.topBanner?.kind === 'penalty');
  assert.ok(pen.length > 0);
  const b = pen[0]!.vm.topBanner!;
  assert.ok(b.kind === 'penalty');
  assert.equal(b.penalty, '5 SECOND TIME PENALTY');
  assert.equal(b.lastName, 'HAMILTON');
  assert.equal(b.firstName, 'Lewis');
  assert.equal(b.expanded, false);
  assert.ok(pen.some((f) => f.vm.topBanner!.kind === 'penalty' && f.vm.topBanner!.expanded));
  const last = frames.at(-1)!.vm.tower.rows.find((r) => r.code === 'HAM')!;
  assert.equal(last.penalty, true);
  assert.ok(frames.at(-1)!.vm.tower.rows.filter((r) => r.penalty).length === 1);
});

test('NEW RACE LEADER: 선두가 바뀐 뒤 3초 지나 6초간', () => {
  const ld = frames.filter((f) => f.vm.topBanner?.kind === 'leader');
  assert.ok(ld.length > 0);
  const b = ld[0]!.vm.topBanner!;
  assert.ok(b.kind === 'leader' && b.name === 'RUSSELL');
  const change = frames.find((f) => f.vm.tower.rows[0]?.code === 'RUS')!;
  const delay = ld[0]!.t - change.t;
  assert.ok(delay >= 2.9 && delay <= 3.6, `${delay}`);
  assert.ok(ld.at(-1)!.t - ld[0]!.t <= 6.1);
});

test('LAPS TO GO: 10·5·3·2랩 전, 마지막 랩', () => {
  const texts = [...new Set(frames.map((f) => f.vm.lapsToGo?.text).filter(Boolean))];
  assert.deepEqual(texts, ['10 LAPS TO GO', '5 LAPS TO GO', '3 LAPS TO GO', '2 LAPS TO GO', 'FINAL LAP']);
});

test('배틀 모드: 2랩 이후 1초 안이면 BATTLE FOR 1ST, 세이프티카 중에는 꺼짐', () => {
  const on = frames.filter((f) => f.vm.tower.battle);
  assert.ok(on.length > 0);
  assert.equal(on[0]!.vm.tower.modeTitle, 'BATTLE FOR 1ST');
  assert.ok(on.every((f) => f.vm.tower.status === null));
  assert.ok(on.every((f) => f.vm.tower.battle!.gaps.length === f.vm.tower.battle!.count - 1));
  assert.ok(on.every((f) => (f.vm.tower.lap?.current ?? 0) >= 2));
  assert.match(on[0]!.vm.tower.battle!.gaps[0]!, /^\+\d\.\d{3}$/);
});

test('FASTEST LAP: FTLP 이벤트마다 상단 배너, 랩타임 형식', () => {
  const fl = frames.filter((f) => f.vm.topBanner?.kind === 'fastestLap');
  assert.ok(fl.length > 0);
  const ids = [...new Set(fl.map((f) => f.vm.topBanner!.id))];
  assert.equal(ids.length, 2);
  const b = fl[0]!.vm.topBanner!;
  assert.ok(b.kind === 'fastestLap');
  assert.equal(b.time, '1:31.734');
  assert.ok(b.firstName.length > 0 && b.lastName.length > 0);
  // 한 번에 6.5초 이하
  const first = fl.filter((f) => f.vm.topBanner!.id === ids[0]);
  assert.ok(first.at(-1)!.t - first[0]!.t <= 6.6);
});

test('배틀 카드 (고전 모드): 배틀이 켜질 때 앞차·뒤차 두 장, 8초', async () => {
  const { OVERLAY_OPTIONS } = await import('../src/settings.ts');
  const frames: { t: number; vm: OverlayVM }[] = [];
  OVERLAY_OPTIONS.duelStyle = 'classic';
  try {
    const e = new OverlayEngine();
    for (const p of generateMockRace()) {
      e.ingest(p.data);
      if (p.t % 500 === 0) frames.push({ t: p.t / 1000, vm: e.viewModel() });
    }
  } finally { OVERLAY_OPTIONS.duelStyle = 'battery'; }
  assert.ok(frames.every((f) => !f.vm.batteryDuel));
  const bc = frames.filter((f) => f.vm.battleCard);
  assert.ok(bc.length > 0);
  const firstOn = frames.find((f) => f.vm.tower.battle)!;
  assert.ok(Math.abs(bc[0]!.t - firstOn.t) <= 0.6, `${bc[0]!.t} vs ${firstOn.t}`);
  const c = bc[0]!.vm.battleCard!;
  assert.equal(c.cars[0].position, 1);
  assert.equal(c.cars[1].position, 2);
  const same = bc.filter((f) => f.vm.battleCard!.id === c.id);
  assert.ok(same.at(-1)!.t - same[0]!.t <= 8.1);
});

test('팀 라디오: 운영자가 띄우면 헤더 → 2초 뒤 인용문, 10초 뒤 사라짐', () => {
  const e = new OverlayEngine();
  const all = [...generateMockRace()];
  let i = 0;
  const until = (ms: number) => { for (; i < all.length && all[i]!.t <= ms; i++) e.ingest(all[i]!.data); return e.viewModel(); };
  until(300_000);
  e.control({ type: 'teamRadio', carIndex: 0, quote: 'box box, box box' });
  let vm = until(300_500);
  assert.ok(vm.teamRadio);
  assert.equal(vm.teamRadio!.quote, 'BOX BOX, BOX BOX');
  assert.equal(vm.teamRadio!.expanded, false);
  vm = until(303_000);
  assert.equal(vm.teamRadio!.expanded, true);
  vm = until(311_000);
  assert.equal(vm.teamRadio, null);
  e.control({ type: 'teamRadio', carIndex: 1, quote: null });
  vm = until(312_000);
  assert.equal(vm.teamRadio!.quote, null);
  e.control({ type: 'teamRadio', carIndex: null, quote: null });
  assert.equal(e.viewModel().teamRadio, null);
});

test('상단 가운데: 배너와 LAPS TO GO는 동시에 뜨지 않는다', () => {
  assert.ok(frames.every((f) => !(f.vm.topBanner && f.vm.lapsToGo)));
});

test('PIT WINDOW: 플레이어가 이상 랩 2랩 전에 닿으면 자동으로 한 번, 9초간', () => {
  const pw = frames.filter((f) => f.vm.pitWindow);
  assert.ok(pw.length > 0);
  const w = pw[0]!.vm.pitWindow!;
  assert.equal(w.fromLap, 5);
  assert.equal(w.toLap, 8);
  assert.equal(w.tyre !== undefined, true);
  const ids = new Set(pw.map((f) => f.vm.pitWindow!.id));
  assert.equal(ids.size, 1);
  const span = pw.at(-1)!.t - pw[0]!.t;
  assert.ok(span >= 8 && span <= 9.5, `span ${span}`);
});

/** 목 레이스 300초부터 이벤트를 넣고 340초까지 상단 배너·타워를 모은다 */
async function runWithEvents(events: (uid: bigint, t0: number) => Buffer[], until = 340_000) {
  const e = new OverlayEngine();
  let uid: bigint | null = null;
  let t0 = 0;
  const seen: { t: number; b: NonNullable<OverlayVM['topBanner']> }[] = [];
  const towers: { t: number; vm: OverlayVM }[] = [];
  for (const p of generateMockRace()) {
    e.ingest(p.data);
    if (p.t < 300_000) { if (p.t % 500 === 0) e.viewModel(); continue; }
    if (p.t > until) break;
    if (uid === null) { uid = e.state.sessionUID!; t0 = e.state.sessionTime; for (const d of events(uid, t0)) e.ingest(d); }
    if (p.t % 500 === 0) {
      const vm = e.viewModel(); towers.push({ t: e.state.sessionTime - t0, vm });
      const b = vm.topBanner; if (b && !seen.some((x) => x.b.id === b.id)) seen.push({ t: e.state.sessionTime - t0, b });
    }
  }
  return { seen, towers };
}

test('스튜어드 연출: 접촉(COLL) → UNDER INVESTIGATION + 타워 노란 ! → 처벌 없으면 NO FURTHER INVESTIGATION, 리타이어 → STOPPED', async () => {
  const { encodeEvent } = await import('../src/mock/encode.ts');
  const { seen, towers } = await runWithEvents((uid, t0) => [
    encodeEvent({ code: 'COLL', vehicle1Idx: 0, vehicle2Idx: 1, severity: 1 }, { sessionUID: uid, sessionTime: t0 }),
    encodeEvent({ code: 'COLL', vehicle1Idx: 1, vehicle2Idx: 0, severity: 1 }, { sessionUID: uid, sessionTime: t0 + 1 }), // 같은 두 차 30초 안: 무시
    encodeEvent({ code: 'RTMT', vehicleIdx: 5, reason: 8 }, { sessionUID: uid, sessionTime: t0 + 1 }),
  ]);
  const rc = seen.filter((x) => x.b.kind === 'raceControl');
  assert.equal(rc.length, 2);
  const [inv, nfi] = rc.map((x) => x.b);
  assert.ok(inv!.kind === 'raceControl' && / INCIDENT$/.test(inv!.title) && inv!.label === 'FIA STEWARDS' && inv!.tab === 'investigation');
  assert.match(inv!.kind === 'raceControl' ? inv!.detail ?? '' : '', /^LAP \d+ - COLLISION - UNDER INVESTIGATION$/);
  assert.ok(nfi!.kind === 'raceControl' && nfi!.title === (inv as { title: string }).title && nfi!.tab === null);
  assert.match(nfi!.kind === 'raceControl' ? nfi!.detail ?? '' : '', /NO FURTHER INVESTIGATION$/);
  const dt = rc[1]!.t - rc[0]!.t;
  assert.ok(dt >= 19.9 && dt <= 21, `${dt}`);
  // 조사 중 두 행에 노란 !, 결과 뒤에는 없음
  const mid = towers.find((x) => x.t > rc[0]!.t + 3.5)!;
  const badged = (vm: OverlayVM) => vm.tower.rows.filter((r) => r.badges.some((b) => b.kind === 'investigation')).map((r) => r.carIndex).sort();
  assert.deepEqual(badged(mid.vm), [0, 1]);
  assert.deepEqual(badged(towers.at(-1)!.vm), []);
  const al = seen.filter((x) => x.b.kind === 'alert');
  assert.equal(al.length, 1);
  assert.ok(al[0]!.b.kind === 'alert' && al[0]!.b.alert === 'STOPPED');
});

test('스튜어드 연출: 접촉 뒤 처벌(PENA)이 오면 조사 배너 → 20초 뒤 페널티 배너, 그 전까지 타워 빨간 ! 숨김', async () => {
  const { encodeEvent } = await import('../src/mock/encode.ts');
  const { seen, towers } = await runWithEvents((uid, t0) => [
    encodeEvent({ code: 'COLL', vehicle1Idx: 2, vehicle2Idx: 3, severity: 1 }, { sessionUID: uid, sessionTime: t0 }),
    encodeEvent({ code: 'PENA', penaltyType: 4, infringementType: 3, vehicleIdx: 2, otherVehicleIdx: 3, time: 5, lapNum: 3, placesGained: 0 }, { sessionUID: uid, sessionTime: t0 + 0.5 }),
  ]);
  const inv = seen.find((x) => x.b.kind === 'raceControl')!;
  const pen = seen.find((x) => x.b.kind === 'penalty')!;
  assert.ok(inv && pen && pen.t - inv.t >= 19.9, `${pen?.t} ${inv?.t}`);
  assert.ok(pen.b.kind === 'penalty' && pen.b.penalty === '5 SECOND TIME PENALTY' && pen.b.line2.endsWith('CAUSING A COLLISION'));
  assert.ok(!seen.some((x) => x.b.kind === 'raceControl' && /NO FURTHER/.test(x.b.detail ?? '')));
  const row = (vm: OverlayVM) => vm.tower.rows.find((r) => r.carIndex === 2)!;
  const before = towers.filter((x) => x.t > inv.t + 3.5 && x.t < pen.t);
  assert.ok(before.length > 0 && before.every((x) => !row(x.vm).badges.some((b) => b.kind === 'penalty' || b.kind === 'penTime')));
  assert.ok(before.every((x) => row(x.vm).badges.some((b) => b.kind === 'investigation')));
});

test('스튜어드 연출: 비추는 차가 없는 접촉은 처벌이 없으면 배너 없음 (게임 COLL 남발, 카타르 게임 녹화)', async () => {
  const { encodeEvent } = await import('../src/mock/encode.ts');
  const { seen } = await runWithEvents((uid, t0) => [
    encodeEvent({ code: 'COLL', vehicle1Idx: 7, vehicle2Idx: 8, severity: 1 }, { sessionUID: uid, sessionTime: t0 }),
  ]);
  assert.equal(seen.filter((x) => x.b.kind === 'raceControl').length, 0);
});

test('배터리 배틀 카드 (중국 GP): 1초 안 두 차, 앞차 왼쪽, 배터리 %·오버테이크', () => {
  const d = frames.filter((f) => f.vm.batteryDuel);
  assert.ok(d.length > 0);
  const c = d[0]!.vm.batteryDuel!;
  assert.equal(c.cars[1].position, c.cars[0].position + 1);
  assert.ok(c.cars.every((x) => x.battery !== null && x.battery >= 0 && x.battery <= 100));
  const same = d.filter((f) => f.vm.batteryDuel!.id === c.id);
  assert.ok(same.at(-1)!.t - same[0]!.t <= 45.1);
});

test('중간 배틀 (중국 GP BATTLE FOR 9TH): 기준 차 주변 1초 배틀, 제목은 타워 안', () => {
  const e = new OverlayEngine();
  e.control({ type: 'highlight', carIndex: 9 });
  let mid: OverlayVM | null = null;
  for (const p of generateMockRace()) {
    e.ingest(p.data);
    if (p.t % 500 === 0) { const vm = e.viewModel(); if (vm.tower.battle && vm.tower.battle.from > 0) { mid = vm; break; } }
  }
  assert.ok(mid);
  const b = mid!.tower.battle!;
  assert.match(b.title, /^BATTLE FOR \d+(ST|ND|RD|TH)$/);
  assert.equal(b.title, `BATTLE FOR ${['ST', 'ND', 'RD'][b.from] ? '' : ''}${b.title.replace('BATTLE FOR ', '')}`);
  assert.notEqual(mid!.tower.modeTitle, b.title);
  assert.ok(b.carIndexes.includes(9));
});

test('배틀 예고 (VymaxCore Battle Forecast): 랩마다 줄어드는 간격으로 남은 랩 계산, 10초 뒤 내려가고 같은 쌍은 5분 뒤에', async () => {
  const { RaceGraphicsDirector } = await import('../src/logic/raceGraphics.ts');
  const d = new RaceGraphicsDirector();
  // 0: 선두, 1: 2위(멀리), 2: 3위가 2위를 랩당 0.5초씩 따라잡는다
  const mk = (i: number, name: string, team: number) => ({
    index: i, participant: { name, teamId: team, raceNumber: 10 + i }, status: null, telemetry: null, telemetry2: null,
    lap: { carPosition: i + 1, resultStatus: 2, currentLapNum: 1, deltaToCarInFrontInMS: 0, pitStatus: 0 },
  });
  const cars = [mk(0, 'VERSTAPPEN', 2), mk(1, 'HAMILTON', 1), mk(2, 'ANTONELLI', 0)];
  const state: any = { sessionUID: 1n, sessionTime: 0, session: { sessionType: 15, safetyCarStatus: 0, totalLaps: 30 }, cars, events: [], redFlag: { active: false } };
  const shown: any[] = [];
  for (let lap = 1; lap <= 14; lap++) {
    for (let k = 0; k < 90; k++) {
      state.sessionTime += 1;
      for (const c of cars) c.lap.currentLapNum = lap;
      cars[1]!.lap.deltaToCarInFrontInMS = 15000;
      cars[2]!.lap.deltaToCarInFrontInMS = Math.max(0, 6000 - (lap - 1) * 500 - Math.round(k * 500 / 90));
      const f = d.build(state).battleForecast;
      if (f && shown.at(-1)?.id !== f.id) shown.push({ ...f, t: state.sessionTime, lap });
      if (f) shown.at(-1).last = state.sessionTime;
    }
  }
  // 같은 쌍은 5분에 한 번 (줄어드는 랩 수로 다시)
  assert.ok(shown.length >= 2);
  assert.ok(shown[1].t - shown[0].t >= 300);
  assert.ok(shown[1].laps < shown[0].laps);
  const f = shown[0];
  assert.equal(f.lap, 3); // 1·2·3랩 시작 간격 3개가 모이면
  assert.equal(f.position, 2);
  assert.equal(f.laps, Math.ceil((5.0 - 1) / 0.5));
  assert.match(f.gap, /^\+5\.0\d\ds$/);
  assert.deepEqual(f.cars.map((c: any) => c.lastName), ['HAMILTON', 'ANTONELLI']);
  assert.equal(f.cars[0].firstName, 'Lewis');
  assert.ok(f.last - f.t <= 10);
});

test('하단 배틀 그래픽이 깜빡이지 않는다: 배터리 모드에서 고전 카드 없음, 한 번에 하나, 내려간 뒤 8초 비움', () => {
  const bottom = (vm: OverlayVM) => vm.batteryDuel?.id ?? vm.battleCard?.id ?? vm.battleForecast?.id ?? null;
  assert.ok(frames.every((f) => !f.vm.battleCard));
  assert.ok(frames.every((f) => [f.vm.batteryDuel, f.vm.battleCard, f.vm.battleForecast].filter(Boolean).length <= 1));
  const runs: { id: string; from: number; to: number }[] = [];
  for (const f of frames) {
    const id = bottom(f.vm);
    const last = runs.at(-1);
    if (id && last?.id === id && f.t - last.to <= 0.6) last.to = f.t;
    else if (id) runs.push({ id, from: f.t, to: f.t });
  }
  for (let i = 1; i < runs.length; i++) assert.ok(runs[i]!.from - runs[i - 1]!.to >= 7.9, `${runs[i - 1]!.id} → ${runs[i]!.id}`);
  for (const r of runs.filter((x) => x.id.startsWith('duel:'))) assert.ok(r.to - r.from >= 9.4 || r === runs.at(-1), `${r.id} ${r.to - r.from}`);
});

test('배터리 카드: 간격이 잠깐 벌어져도(1.5초 넘김 2초) 그대로, 추월해도 같은 카드', async () => {
  const { RaceGraphicsDirector } = await import('../src/logic/raceGraphics.ts');
  // 최대 표시 시간에 걸리지 않게 HIGH(예전 동작) 정책으로 본다
  const { BATTLE_POLICY, BATTLE_PRESETS } = await import('../src/logic/battlePolicy.ts');
  const saved = { ...BATTLE_POLICY }; Object.assign(BATTLE_POLICY, BATTLE_PRESETS.high);
  const d = new RaceGraphicsDirector();
  const mk = (i: number, name: string, team: number) => ({
    index: i, participant: { name, teamId: team, raceNumber: 10 + i }, status: null, telemetry: null, telemetry2: null,
    lap: { carPosition: i + 1, resultStatus: 2, currentLapNum: 3, deltaToCarInFrontInMS: 0, pitStatus: 0 },
  });
  const cars = [mk(0, 'VERSTAPPEN', 2), mk(1, 'HAMILTON', 1), mk(2, 'ANTONELLI', 0)];
  cars[2]!.lap.deltaToCarInFrontInMS = 20000;
  const state: any = { sessionUID: 1n, sessionTime: 0, session: { sessionType: 15, safetyCarStatus: 0, totalLaps: 30 }, cars, events: [], redFlag: { active: false } };
  const ids: (string | null)[] = [];
  for (let k = 0; k < 400; k++) {
    state.sessionTime += 0.1;
    const t = state.sessionTime;
    // 0.8초 → 6~8초 사이 2초 벌어짐 → 12초에 추월 (순위 맞바꿈) → 25초부터 3초 넘게 벌어짐
    // 간격은 언제나 뒤차(순위 숫자가 큰 차)에 적는다: 추월 뒤에는 cars[0]이 뒤차
    const gapMs = t >= 6 && t < 8 ? 2000 : t >= 25 ? 3000 : 800;
    if (t >= 12) { cars[0]!.lap.carPosition = 2; cars[1]!.lap.carPosition = 1; cars[0]!.lap.deltaToCarInFrontInMS = gapMs; cars[1]!.lap.deltaToCarInFrontInMS = 0; }
    else cars[1]!.lap.deltaToCarInFrontInMS = gapMs;
    ids.push(d.build(state).batteryDuel?.id ?? null);
  }
  const shown = ids.filter(Boolean);
  assert.equal(new Set(shown).size, 1);
  const firstOn = ids.findIndex(Boolean), lastOn = ids.length - 1 - [...ids].reverse().findIndex(Boolean);
  assert.ok(ids.slice(firstOn, lastOn + 1).every(Boolean), '중간에 끊기지 않음');
  assert.ok(lastOn * 0.1 >= 27.5 && lastOn * 0.1 < 29, `${lastOn * 0.1}`);
  Object.assign(BATTLE_POLICY, saved);
});
