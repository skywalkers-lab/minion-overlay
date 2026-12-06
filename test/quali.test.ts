import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockQualifying } from '../src/mock/quali.ts';
import { generateMockRace } from '../src/mock/scenario.ts';
import { OverlayEngine } from '../src/engine.ts';
import { eliminationCutoff, formatClock, ordinal, qualiStage } from '../src/logic/quali.ts';
import type { OverlayVM } from '../src/viewmodel/types.ts';

function run(gen: Iterable<{ t: number; data: Buffer }>, every = 250): { t: number; vm: OverlayVM }[] {
  const e = new OverlayEngine();
  const out: { t: number; vm: OverlayVM }[] = [];
  for (const p of gen) {
    e.ingest(p.data);
    if (p.t % every === 0) out.push({ t: p.t / 1000, vm: e.viewModel() });
  }
  return out;
}

const quali = run(generateMockQualifying());

test('퀄리 규칙: 단계, 탈락선, 시계, 서수', () => {
  assert.equal(qualiStage(5), 1);
  assert.equal(qualiStage(11), 2);
  assert.equal(qualiStage(15), null);
  assert.equal(eliminationCutoff(1, 22), 16);
  assert.equal(eliminationCutoff(2, 22), 10);
  assert.equal(eliminationCutoff(1, 20), 15);
  assert.equal(eliminationCutoff(3, 22), null);
  assert.equal(formatClock(859), '14:19');
  assert.equal(formatClock(3723), '1:02:03');
  assert.deepEqual([1, 2, 3, 4, 11, 16, 22].map(ordinal), ['1ST', '2ND', '3RD', '4TH', '11TH', '16TH', '22ND']);
});

test('퀄리 타워: Q1 시계, 1위 랩타임·간격·Out Lap, 17위부터 탈락 구역', () => {
  const last = quali.at(-1)!.vm.tower;
  assert.equal(last.mode, 'qualifying');
  assert.equal(last.lap, null);
  assert.equal(last.clock?.label, 'Q1');
  assert.match(last.clock!.text, /^\d+:\d{2}$/);
  assert.equal(last.eliminationFrom, 17);
  assert.ok(last.rows.filter((r) => r.eliminated).every((r) => r.position >= 17));
  const p1 = last.rows[0]!.value;
  assert.ok(p1.kind === 'text' && /^1:\d{2}\.\d{3}$/.test(p1.text));
  const p2 = last.rows[1]!.value;
  assert.ok(p2.kind === 'gap' && /^\+\d\.\d{3}$/.test(p2.text));
  const outLap = quali.flatMap((f) => f.vm.tower.rows).find((r) => r.value.kind === 'text' && r.value.text === 'Out Lap');
  assert.ok(outLap);
});

test('최고 섹터 플래그: 새 세션 최고에서만, 2초 뒤 펼침, 6초 뒤 사라짐', () => {
  const flags = quali.filter((f) => f.vm.sectorFlag);
  assert.ok(flags.length > 0);
  const first = flags[0]!.vm.sectorFlag!;
  assert.equal(first.name, 'VERSTAPPEN');
  assert.equal(first.sector, 1);
  assert.equal(first.expanded, false);
  const sameId = flags.filter((f) => f.vm.sectorFlag!.id === first.id);
  assert.ok(sameId.some((f) => f.vm.sectorFlag!.expanded));
  const span = sameId.at(-1)!.t - sameId[0]!.t;
  assert.ok(span <= 6.1, `held ${span}s`);
  // 같은 섹터의 플래그 시간은 계속 빨라진다
  const s1 = [...new Map(flags.filter((f) => f.vm.sectorFlag!.sector === 1).map((f) => [f.vm.sectorFlag!.id, f.vm.sectorFlag!.time])).values()];
  const ms = s1.map((x) => Number(x.replace(':', '')));
  for (let i = 1; i < ms.length; i++) assert.ok(ms[i]! < ms[i - 1]!, `${s1}`);
});

test('결과 카드: 1위·탈락 경계 차만, 랩 타이머 완료 뒤 등장, 무효 랩 없음', () => {
  const cards = quali.filter((f) => f.vm.resultCard);
  assert.ok(cards.length > 0);
  const first = cards[0]!;
  assert.equal(first.vm.resultCard!.lastName, 'VERSTAPPEN');
  assert.equal(first.vm.resultCard!.firstName, 'Max');
  assert.equal(first.vm.resultCard!.note, 'PROVISIONAL P1');
  // (순위는 카드가 떠 있는 동안의 실제 순위라, 그 사이 다른 차에 밀리면 2위일 수 있다)
  // 랩 완료 뒤 약 4초 (랩 타이머 완료 표시 기간) 지나서
  const finish = quali.find((f) => f.vm.lapTimers.slots.some((s) => s.name === 'VERSTAPPEN' && s.phase === 'finished'))!;
  assert.ok(first.t - finish.t >= 3.9, `${first.t - finish.t}`);
  const all = [...new Map(cards.map((c) => [c.vm.resultCard!.id, c.vm.resultCard!])).values()];
  assert.ok(all.every((c) => c.position <= 2 || (c.position >= 15 && c.position <= 18)), JSON.stringify(all.map((c) => c.position)));
  assert.ok(all.every((c) => c.lastName !== 'COLAPINTO' || c.position > 0));
  const elim = all.find((c) => c.eliminated);
  if (elim) assert.match(elim.note, /^GAP TO 16TH · /);
});

test('레이스에서는 퀄리 그래픽 없음', () => {
  const race = run(generateMockRace(), 1000);
  assert.ok(race.every((f) => f.vm.sectorFlag === null && f.vm.resultCard === null && f.vm.tower.clock === null && f.vm.tower.eliminationFrom === null));
});
