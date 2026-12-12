import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MiniSectorTracker } from '../src/logic/miniSectors.ts';

/** 차 두 대가 일정 속도로 2400m 트랙을 돈다 (플라잉 랩, 퀄리). speed: m/ms */
function drive(t: MiniSectorTracker, laps: { car: number; lap: number; speed: number }[]) {
  const L = 2400;
  for (let ms = 0; ms <= L / Math.min(...laps.map((l) => l.speed)); ms += 50) {
    const cars = laps.map((l) => ({ index: l.car, participant: {}, timing: { lastFinished: null },
      lap: { lapDistance: Math.min(L - 1, ms * l.speed), currentLapTimeInMS: ms, currentLapNum: l.lap, driverStatus: 1, currentLapInvalid: 0 } }));
    t.update({ sessionUID: 1n, session: { trackLength: L, sector2LapDistanceStart: 800, sector3LapDistanceStart: 1600, sessionType: 12 }, cars } as any);
  }
}

test('미니섹터: 섹터마다 6칸, 세션 최고 퍼플, 자기 최고 그린, 느리면 옐로', () => {
  const t = new MiniSectorTracker();
  drive(t, [{ car: 0, lap: 2, speed: 0.06 }]);
  const a = t.colors(0)!;
  assert.equal(a.length, 18);
  assert.ok(a.slice(0, 17).every((c) => c === 'p'), a.join(','));
  drive(t, [{ car: 1, lap: 2, speed: 0.05 }]); // 첫 기록은 자기 최고 = 그린
  assert.ok(t.colors(1)!.slice(0, 17).every((c) => c === 'g'));
  drive(t, [{ car: 1, lap: 3, speed: 0.045 }]);
  assert.ok(t.colors(1)!.slice(0, 17).every((c) => c === 'y'), t.colors(1)!.join(','));
  drive(t, [{ car: 1, lap: 4, speed: 0.055 }]);
  assert.ok(t.colors(1)!.slice(0, 17).every((c) => c === 'g'), t.colors(1)!.join(','));
});
