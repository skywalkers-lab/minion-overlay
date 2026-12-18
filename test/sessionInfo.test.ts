import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockRace } from '../src/mock/scenario.ts';
import { OverlayEngine } from '../src/engine.ts';
import { flagCodeOf, trackInfo } from '../src/shared/tracks.ts';
import { sessionName } from '../src/logic/sessionInfo.ts';

test('세션 정보 띠: 세션 시작 뒤 자동 한 번 9초, 트랙·세션 이름', () => {
  const e = new OverlayEngine();
  const seen = new Map<string, number[]>();
  for (const p of generateMockRace()) {
    e.ingest(p.data);
    if (p.t % 500 === 0) { const v = e.viewModel().sessionInfo; if (v) { const a = seen.get(v.id) ?? []; a.push(e.state.sessionTime); seen.set(v.id, a); } }
    if (p.t > 60_000) break;
  }
  assert.equal(seen.size, 1);
  const [id, times] = [...seen][0]!;
  assert.ok(id.startsWith('si:'));
  assert.ok(times.at(-1)! - times[0]! <= 9 && times.at(-1)! - times[0]! >= 8);
  const vm = (() => { const e2 = new OverlayEngine(); for (const p of generateMockRace()) { e2.ingest(p.data); const v = e2.viewModel().sessionInfo; if (v) return v; } return null; })()!;
  assert.equal(vm.event, 'LAS VEGAS GRAND PRIX');
  assert.equal(vm.session, 'RACE');
  assert.equal(vm.place, 'Las Vegas, United States');
  assert.equal(vm.flag, 'us');
});

test('트랙 표와 국기 파일 이름 (VymaxCore 스페인어 이름도)', () => {
  assert.equal(trackInfo(16)?.country, 'Brazil');
  assert.equal(flagCodeOf('España.png'), 'es');
  assert.equal(flagCodeOf('Estados Unidos.png'), 'us');
  assert.equal(flagCodeOf('United Kingdom.png'), 'gb');
  assert.equal(flagCodeOf('Narnia.png'), null);
  assert.equal(sessionName(6), 'QUALIFYING');
  assert.equal(sessionName(12), 'SPRINT SHOOTOUT');
});
