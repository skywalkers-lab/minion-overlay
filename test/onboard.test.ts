import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockQualifying } from '../src/mock/quali.ts';
import { OverlayEngine } from '../src/engine.ts';
import { parsePacket } from '../src/parser/packets.ts';
import { encodeCarTelemetry } from '../src/mock/encode.ts';
import type { CarGaugeVM, OverlayVM } from '../src/viewmodel/types.ts';
import { haloLowerOf } from '../src/logic/onboard.ts';

test('Car Telemetry 파서: 명세 크기 1448, 값 왕복', () => {
  const buf = encodeCarTelemetry([{ speed: 321, throttle: 1, brake: 0, gear: 8, engineRPM: 11800, drs: 1 }]);
  assert.equal(buf.length, 1448);
  const p = parsePacket(buf)!;
  assert.equal(p.kind, 'carTelemetry');
  if (p.kind !== 'carTelemetry') return;
  const d = p.packet.carTelemetryData[0]!;
  assert.deepEqual([d.speed, d.throttle, d.brake, d.gear, d.engineRPM, d.drs], [321, 1, 0, 8, 11800, 1]);
});

function run(onboardAt: number | null): { t: number; vm: OverlayVM }[] {
  const e = new OverlayEngine();
  e.control({ type: 'highlight', carIndex: 2 }); // NORRIS
  const out: { t: number; vm: OverlayVM }[] = [];
  for (const p of generateMockQualifying()) {
    if (onboardAt !== null && p.t === onboardAt) e.control({ type: 'onboard', on: true });
    e.ingest(p.data);
    if (p.t % 100 === 0) out.push({ t: p.t / 1000, vm: e.viewModel() });
    if (p.t > 150_000) break;
  }
  return out;
}

test('라이브 스피드: 직선 풀 스로틀에서 뜨고, 이름 헤더로 바뀌고, 브레이크에서 사라짐', () => {
  const f = run(null);
  const shown = f.filter((x) => x.vm.liveSpeed);
  assert.ok(shown.length > 0);
  const first = shown[0]!.vm.liveSpeed!;
  assert.equal(first.gauge.name, 'NORRIS');
  assert.ok(first.gauge.speedKmh >= 280);
  assert.equal(first.header, 'live');
  const same = shown.filter((x) => x.vm.liveSpeed!.id === first.id);
  assert.ok(same.some((x) => x.vm.liveSpeed!.header === 'name'));
  const end = f.indexOf(same.at(-1)!);
  const after = f[end + 1]!;
  assert.equal(after.vm.liveSpeed, null);
  assert.ok(same.at(-1)!.t - same[0]!.t >= 2.9);
  assert.equal(first.gauge.speedMph, Math.round(first.gauge.speedKmh * 0.621371));
});

test('헤일로 HUD: 온보드를 켜면 기준 차 계기, 라이브 스피드는 숨김', () => {
  const f = run(60_000);
  const on = f.filter((x) => x.t >= 60.1);
  assert.ok(on.every((x) => x.vm.liveSpeed === null));
  const withGauge = on.filter((x) => x.vm.halo);
  assert.ok(withGauge.length > 0);
  const g = withGauge.at(-1)!.vm.halo!.gauge;
  assert.equal(g.name, 'NORRIS');
  assert.ok(g.throttle >= 0 && g.throttle <= 1 && g.brake >= 0 && g.brake <= 1);
  assert.ok(g.ers !== null && g.ers > 0 && g.ers <= 1);
  const h = withGauge.at(-1)!.vm.halo!;
  assert.ok(h.position !== null && h.position >= 1);
  if (h.position! > 1) assert.ok(h.aheadName);
  assert.ok(g.rpm > 0);
});

test('헤일로가 떠도 순위표는 그 차를 강조하지 않는다 (운영자 강조가 없을 때)', () => {
  for (const style of ['halo', 'halo2', 'box'] as const) {
    const e = new OverlayEngine();
    e.control({ type: 'onboard', on: true, style });
    let shown = 0;
    for (const p of generateMockQualifying()) {
      e.ingest(p.data);
      if (p.t > 60_000) break;
      if (p.t % 1000 !== 0) continue;
      const vm = e.viewModel();
      if (!(style === 'box' ? vm.liveSpeed : vm.halo) || vm.tower.rows.length === 0) continue;
      shown++;
      // 랩 이벤트(1위·탈락 직전 통과) 카드는 온보드와 상관없이 나올 수 있다
      if (vm.tower.feature) { assert.ok(['p1', 'escape', 'pole'].includes(vm.tower.feature.reason)); continue; }
      assert.deepEqual(vm.tower.rows.filter((r) => r.highlighted), []);
    }
    assert.ok(shown > 10, `${style}: ${shown}`);
  }
});

test('연습 세션 온보드 기본값은 헤일로 HUD (브라질 FP3)', () => {
  const e = new OverlayEngine();
  e.control({ type: 'highlight', carIndex: 2 });
  e.control({ type: 'onboard', on: true });
  let seen = 0;
  for (const p of generateMockQualifying({ sessionType: 2 })) {
    e.ingest(p.data);
    if (p.t > 5000 && p.t % 1000 === 0) {
      const vm = e.viewModel();
      assert.equal(vm.liveSpeed, null);
      if (vm.halo) seen++;
    }
    if (p.t > 30_000) break;
  }
  assert.ok(seen > 20);
});

test('온보드 T캠(box): 헤일로 대신 이름 헤더 속도 박스가 계속 떠 있음 (브라질 FP2)', () => {
  const e = new OverlayEngine();
  e.control({ type: 'highlight', carIndex: 2 });
  e.control({ type: 'onboard', on: true, style: 'box' });
  let seen = 0;
  for (const p of generateMockQualifying({ sessionType: 2 })) {
    e.ingest(p.data);
    if (p.t > 5000 && p.t % 1000 === 0) {
      const vm = e.viewModel();
      assert.equal(vm.halo, null);
      if (vm.liveSpeed) { seen++; assert.equal(vm.liveSpeed.variant, 'onboard'); assert.equal(vm.liveSpeed.header, 'name'); }
    }
    if (p.t > 30_000) break;
  }
  assert.ok(seen > 20);
});

test('연습 섹터 통과: 큰 차이는 보라 섹터 대비, 색은 섹터 판정 (보라 음수·0 / 초록·노랑 +)', () => {
  const e = new OverlayEngine();
  const seen = new Set<string>();
  for (const p of generateMockQualifying({ sessionType: 2 })) {
    e.ingest(p.data);
    if (p.t % 200 !== 0) continue;
    for (const s of e.viewModel().lapTimers?.slots ?? []) {
      if (s.phase !== 'split' || !s.bigDelta) continue;
      const tone = s.delta!.tone!;
      const sec = s.sectors.find((x) => x.label.startsWith('SECTOR'))!;
      assert.equal(tone, sec.status);
      assert.equal(s.time, s.delta!.text);
      if (tone === 'overall') assert.ok(!s.time.startsWith('+') || s.time === '+0.000', s.time);
      else assert.ok(s.time.startsWith('+'), `${tone} ${s.time}`);
      seen.add(tone);
    }
    if (p.t > 400_000) break;
  }
  assert.ok(seen.size > 0, 'no big-delta split seen');
});

test('헤일로 아래쪽 호: 구간 진행·구간 시간·선두와 간격', () => {
  const state = { session: { trackLength: 3000, sector2LapDistanceStart: 1000, sector3LapDistanceStart: 2200 } } as never;
  const car = { lap: { sector: 1, lapDistance: 1600, currentLapTimeInMS: 50_000, sector1TimeInMS: 30_000, sector2TimeInMS: 0, carPosition: 3, deltaToRaceLeaderInMS: 2953 } } as never;
  const gauge = { ers: 0.26 } as CarGaugeVM;
  const v = haloLowerOf(state, car, gauge, '1,2 3,4');
  assert.equal(v.sector, 1);
  assert.equal(v.sectorFrac, 0.5);
  assert.equal(v.sectorTime, '20.000');
  assert.equal(v.gapToLeader, '+2.953s');
  assert.equal(v.aero, 0.26);
  assert.equal(v.trackPath, '1,2 3,4');
  // 선두는 'LEADER', 1분 넘는 구간 시간은 m:ss.mmm
  const lead = { lap: { sector: 0, lapDistance: 0, currentLapTimeInMS: 75_500, sector1TimeInMS: 0, sector2TimeInMS: 0, carPosition: 1, deltaToRaceLeaderInMS: 0 } } as never;
  const w = haloLowerOf(state, lead, gauge, null);
  assert.equal(w.gapToLeader, 'LEADER');
  assert.equal(w.sectorTime, '1:15.500');
});

test('헤일로 아래쪽 호: 섹터별 시간 3칸, 새 랩 첫 5초는 앞 랩 세 구간, 2025 규정이면 DRS 칸', () => {
  const state = { sessionTime: 100, packetFormat: 2026, session: { trackLength: 3000, sector2LapDistanceStart: 1000, sector3LapDistanceStart: 2200 } } as never;
  const gauge = { ers: 0.5 } as CarGaugeVM;
  const lapBase = { lapDistance: 2500, carPosition: 2, deltaToRaceLeaderInMS: 1000, currentLapNum: 5 };
  const s3 = { lap: { ...lapBase, sector: 2, currentLapTimeInMS: 70_000, sector1TimeInMS: 23_123, sector2TimeInMS: 24_000 }, timing: { lastFinished: null } } as never;
  assert.deepEqual(haloLowerOf(state, s3, gauge, null).sectorTimes, ['23.123', '24.000', '22.877']);
  const s1 = { lap: { ...lapBase, sector: 0, lapDistance: 100, currentLapTimeInMS: 2_000, sector1TimeInMS: 0, sector2TimeInMS: 0 }, timing: { lastFinished: null } } as never;
  assert.deepEqual(haloLowerOf(state, s1, gauge, null).sectorTimes, ['2.000', null, null]);
  // 결승선을 막 넘음: 앞 랩(4랩) 세 구간을 5초 동안 그대로
  const fin = { lapNum: 4, lapMs: 71_000, s1: 23_123, s2: 24_000, s3: 23_877, valid: true, flying: true, sessionTime: 98 };
  const hold = { lap: { ...lapBase, sector: 0, lapDistance: 100, currentLapTimeInMS: 2_000, sector1TimeInMS: 0, sector2TimeInMS: 0 }, timing: { lastFinished: fin } } as never;
  assert.deepEqual(haloLowerOf(state, hold, gauge, null).sectorTimes, ['23.123', '24.000', '23.877']);
  assert.deepEqual(haloLowerOf({ ...(state as object), sessionTime: 104 } as never, hold, gauge, null).sectorTimes, ['2.000', null, null]);
  // DRS: UDP 2025 형식이거나, 2026 팩이 2025 규정이라고 알려 줄 때만
  assert.equal(haloLowerOf(state, s3, gauge, null).drs, null);
  const drsCar = { ...(s3 as object), status: { drsAllowed: 1 }, telemetry: { drs: 1 } } as never;
  assert.deepEqual(haloLowerOf({ ...(state as object), packetFormat: 2025 } as never, drsCar, gauge, null).drs, { allowed: true, open: true });
  const regs25 = { ...(drsCar as object), telemetry2: { regulations2026: false } } as never;
  assert.deepEqual(haloLowerOf(state, regs25, gauge, null).drs, { allowed: true, open: true });
  const regs26 = { ...(drsCar as object), telemetry2: { regulations2026: true } } as never;
  assert.equal(haloLowerOf(state, regs26, gauge, null).drs, null);
  // 2026 SM(직선 모드): AERO 칸에 불 (DRS 시대에는 쓰지 않는다)
  assert.equal(haloLowerOf(state, regs26, { ers: 0.5, aero: 'straight' } as CarGaugeVM, null).straightMode, true);
  assert.equal(haloLowerOf(state, regs26, { ers: 0.5, aero: 'corner' } as CarGaugeVM, null).straightMode, false);
  assert.equal(haloLowerOf(state, regs25, { ers: 0.5, aero: 'straight' } as CarGaugeVM, null).straightMode, false);
});

test('연습 랩 타이머: 최대 세 칸, 한 번 자리 잡은 칸은 옆으로 밀리지 않는다', () => {
  const e = new OverlayEngine();
  const col = new Map<string, number>();
  for (const p of generateMockQualifying({ sessionType: 2 })) {
    e.ingest(p.data);
    if (p.t % 200 !== 0) continue;
    const slots = e.viewModel().lapTimers.slots;
    assert.ok(slots.length <= 3, `${slots.length}`);
    for (const s of slots) {
      if (col.has(s.id)) assert.equal(s.column, col.get(s.id), s.id);
      else col.set(s.id, s.column);
    }
    if (p.t > 600_000) break;
  }
  assert.ok(col.size > 0);
});
