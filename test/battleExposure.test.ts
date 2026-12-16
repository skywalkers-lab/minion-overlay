/**
 * 베타 피드백 2026-12-16 회귀 테스트: 배틀 그래픽 노출 정책(UX-001), 관전 전환 잔류(BUG-001).
 * 번호는 피드백 문서의 TEST-001~012. 렌더러 애니메이션 쪽(006·007·011)은 scripts/battle-render-check.cjs에서 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RaceGraphicsDirector } from '../src/logic/raceGraphics.ts';
import { BATTLE_POLICY, BATTLE_PRESETS, policyFor } from '../src/logic/battlePolicy.ts';
import { focusCarIndex } from '../src/logic/onboard.ts';
import { runSim, simState, type SimOptions } from './battleSim.ts';
import { measure } from '../scripts/battle-metrics.ts';

function withPolicy<T>(p: typeof BATTLE_POLICY, f: () => T): T {
  const saved = { ...BATTLE_POLICY };
  Object.assign(BATTLE_POLICY, p);
  try { return f(); } finally { Object.assign(BATTLE_POLICY, saved); }
}

type Frame = { t: number; tower: string | null; towerCars: number[]; duel: string | null; duelCars: string[]; focus: number | null; focusName: string | null; r: ReturnType<RaceGraphicsDirector['build']> };
function run(o: SimOptions, seconds: number, focusOnly = true, d = new RaceGraphicsDirector()): Frame[] {
  const out: Frame[] = [];
  for (const { t, state } of runSim(o, seconds)) {
    const focus = focusCarIndex(state, null);
    const r = d.build(state, focus, true, focusOnly);
    out.push({
      t, r, focus, focusName: focus !== null ? state.cars[focus]?.participant?.name ?? null : null,
      tower: r.battle ? r.battle.carIndexes.slice(0, 2).sort((x, y) => x - y).join('-') : null, towerCars: r.battle?.carIndexes ?? [],
      duel: r.batteryDuel?.id ?? null, duelCars: r.batteryDuel?.cars.map((c) => c.lastName) ?? [],
    });
  }
  return out;
}
function appearances(frames: Frame[], k: 'tower' | 'duel'): { key: string; from: number; to: number }[] {
  const out: { key: string; from: number; to: number }[] = [];
  let cur: { key: string; from: number; to: number } | null = null;
  for (const f of frames) {
    const v = f[k];
    if (v && (!cur || cur.key !== v)) { cur = { key: v, from: f.t, to: f.t }; out.push(cur); } else if (v && cur) cur.to = f.t;
    if (!v) cur = null;
  }
  return out;
}

test('TEST-001: 같은 두 차가 10분 내내 0.5초로 붙어 있어도 타워 배틀은 몇 번만, 같은 배틀은 쿨타임 뒤에만', () => {
  withPolicy(policyFor('normal'), () => {
    const f = run({ gaps: (i) => (i === 5 ? 0.5 : null), spectate: () => 5 }, 600);
    const a = appearances(f, 'tower');
    assert.ok(a.length >= 1 && a.length <= 4, `등장 ${a.length}회`);
    for (let i = 1; i < a.length; i++) assert.ok(a[i]!.from - a[i - 1]!.to >= BATTLE_POLICY.sameCooldownMs / 1000 - 0.2, '같은 배틀 쿨타임');
    for (const x of a.slice(0, -1)) assert.ok(x.to - x.from <= BATTLE_POLICY.displayMs / 1000 + 0.2, '최대 표시 시간');
    const exposure = f.filter((x) => x.tower).length / f.length;
    assert.ok(exposure < 0.15, `노출 ${exposure}`);
    // 배터리 카드도 붙어 있는 동안 계속 같은 카드 (예전에는 뒤차를 잘못 골라 10초마다 내려가고 다시 떴다)
    const d = appearances(f, 'duel');
    assert.ok(d[0]!.to - d[0]!.from >= BATTLE_POLICY.duelMaxMs / 1000 - 0.5, `첫 배터리 카드 ${d[0]!.to - d[0]!.from}s`);
  });
});

test('TEST-002: 간격이 감지 임계값(1.0초) 부근에서 오르내려도 깜빡이거나 반복 재생되지 않는다', () => {
  withPolicy(policyFor('normal'), () => {
    // 0.85~1.25초를 6초 주기로
    const f = run({ gaps: (i, t) => (i === 1 ? 1.05 + 0.2 * Math.sin((2 * Math.PI * t) / 6) : null), spectate: () => 1 }, 600);
    const a = appearances(f, 'tower');
    assert.ok(a.length <= 5, `등장 ${a.length}회`);
    for (const x of a.slice(0, -1)) assert.ok(x.to - x.from >= 3, `너무 짧은 표시 ${x.to - x.from}s`);
  });
});

test('TEST-003: 배틀이 여러 곳에서 동시에 나도 다른 드라이버 간격이 가려지는 시간은 짧다', () => {
  withPolicy(policyFor('normal'), () => {
    const m = measure(600);
    assert.ok(m.towerExposure <= 0.25, `타워 배틀 노출 ${m.towerExposure}`);
    assert.ok(m.gapVisible >= 0.97, `간격 표시 비율 ${m.gapVisible}`);
    assert.ok(m.towerPerMin <= 1, `분당 ${m.towerPerMin}회`);
  });
});

test('TEST-004·006: 관전 대상을 A → B로 바꾸면 A의 배터리 카드·타워 배틀은 바로 내려가고 B 정보로 바뀐다 (등장 직후에 바꿔도)', () => {
  for (const switchAt of [3.2, 20]) {
    withPolicy(policyFor('normal'), () => {
      // A = 차5 (6위, 0.5초 배틀), B = 차15 (16위, 0.6초 배틀)
      const f = run({ gaps: (i) => (i === 5 ? 0.5 : i === 15 ? 0.6 : null), spectate: (t) => (t < switchAt ? 5 : 15) }, 40);
      const after = f.filter((x) => x.t >= switchAt);
      const wrong = after.filter((x) => (x.duel && !x.duelCars.includes(x.focusName!)) || (x.tower && x.r.battle!.from > 0 && !x.towerCars.includes(15)));
      assert.equal(wrong.length, 0, `잘못된 프레임 ${wrong.length} (전환 ${switchAt}s)`);
      assert.ok(after.some((x) => x.duelCars.includes('OCON')), 'B 배틀 카드가 뜬다');
    });
  }
});

test('TEST-005: A → B → C → A를 1초 간격으로 바꿔도 이전 컨텍스트가 화면을 덮지 않는다', () => {
  withPolicy(policyFor('normal'), () => {
    const f = run({ gaps: (i) => (i === 5 ? 0.5 : i === 10 ? 0.6 : i === 15 ? 0.7 : null), spectate: (t) => (t < 30 ? 5 : t < 31 ? 10 : t < 32 ? 15 : 5) }, 60);
    const wrong = f.filter((x) => (x.duel && !x.duelCars.includes(x.focusName!)) || (x.tower && x.r.battle!.from > 0 && !x.towerCars.includes(x.focus!)));
    assert.equal(wrong.length, 0);
  });
});

test('TEST-007: 배틀이 내려간 바로 다음에 새 배틀이 나도 상태가 꼬이지 않는다 (새 id, 한 번에 하나)', () => {
  withPolicy({ ...policyFor('normal'), sameCooldownMs: 0, globalCooldownMs: 0, displayMs: 0 }, () => {
    const f = run({ gaps: (i, t) => (i === 5 ? (t < 20 ? 0.5 : 2.5) : i === 6 ? (t < 20 ? 2.5 : 0.5) : null), spectate: () => 5 }, 40);
    const a = appearances(f, 'tower');
    assert.ok(a.length >= 2);
    assert.notEqual(a[0]!.key, a[1]!.key);
  });
});

test('TEST-008·009: 새 관전 차의 데이터가 아직 없으면 이전 차 정보를 대신 보여 주지 않는다', () => {
  withPolicy(policyFor('normal'), () => {
    const d = new RaceGraphicsDirector();
    const o: SimOptions = { gaps: (i) => (i === 5 ? 0.5 : null), spectate: (t) => (t < 10 ? 5 : 21) };
    let st = null as ReturnType<typeof simState> | null;
    for (let t = 0; t <= 20; t = Math.round((t + 0.1) * 10) / 10) {
      st = simState(st, o, t);
      if (t >= 10) st.cars[21]!.lap = null; // 새 관전 차(21)의 랩 데이터가 아직 안 옴
      const focus = focusCarIndex(st, null);
      const r = d.build(st, focus, true, true);
      if (t >= 10) {
        assert.equal(r.batteryDuel, null, `${t}s 배터리 카드`);
        assert.ok(!r.battle || r.battle.from === 0, `${t}s 타워 배틀`);
      }
    }
  });
});

test('TEST-010: 관전 전환이 선두 배틀·전역 그래픽에는 영향을 주지 않는다', () => {
  withPolicy(policyFor('high'), () => {
    const f = run({ gaps: (i) => (i === 1 ? 0.4 : null), spectate: (t) => (t < 10 ? 8 : t < 11 ? 12 : 3) }, 30);
    const lead = f.filter((x) => x.t >= 5);
    assert.ok(lead.every((x) => x.tower === '0-1'), '선두 배틀이 그대로');
  });
});

test('TEST-012: 세션이 바뀌면 이전 배틀 상태를 이어 쓰지 않는다', () => {
  withPolicy(policyFor('high'), () => {
    const d = new RaceGraphicsDirector();
    const f1 = run({ gaps: (i) => (i === 5 ? 0.5 : null), spectate: () => 5 }, 20, true, d);
    assert.ok(f1[f1.length - 1]!.tower && f1[f1.length - 1]!.duel);
    // 같은 디렉터에 새 세션(UID 2), 간격은 모두 벌어짐
    let st = simState(null, { gaps: () => null, spectate: () => 5 }, 0.1);
    st.sessionUID = 2n;
    const r = d.build(st, 5, true, true);
    assert.equal(r.battle, null);
    assert.equal(r.batteryDuel, null);
    st = simState(st, { gaps: (i) => (i === 5 ? 0.5 : null), spectate: () => 5 }, 0.5); st.sessionUID = 2n;
    assert.equal(d.build(st, 5, true, true).battle, null, '새 세션에서는 감지 유지 시간부터 다시');
  });
});

test('빈도 OFF: 배틀 그래픽이 하나도 안 뜬다, HIGH: 예전처럼 배틀이 이어지는 동안 계속', () => {
  withPolicy(BATTLE_PRESETS.off, () => {
    const f = run({ gaps: (i) => (i === 1 || i === 5 ? 0.4 : null), spectate: () => 5 }, 120, false);
    assert.ok(f.every((x) => !x.r.battle && !x.r.batteryDuel && !x.r.battleCard && !x.r.battleForecast));
  });
  withPolicy(BATTLE_PRESETS.high, () => {
    const f = run({ gaps: (i) => (i === 5 ? 0.5 : null), spectate: () => 5 }, 120);
    assert.equal(appearances(f, 'tower').length, 1);
  });
});

test('설정: 예전 settings.json(빈도 없음)은 그대로 읽히고 빈도는 NORMAL, 잘못된 CUSTOM 값은 범위 안으로', async () => {
  const { sanitizeSettings } = await import('../src/settings.ts');
  const s = sanitizeSettings({ options: { focusOnly: false, duelStyle: 'china' }, layout: { tower: { on: true, x: 12, y: 3, scale: 1 } } });
  assert.equal(s.options.battleFrequency, 'normal');
  assert.equal(s.options.focusOnly, false);
  assert.equal(s.options.duelStyle, 'china');
  assert.equal(s.layout.tower!.x, 12);
  const c = sanitizeSettings({ options: { battleFrequency: 'custom', battleCustom: { detectGapMs: 2000, exitGapMs: 500, displayMs: -5 } } });
  assert.equal(c.options.battleCustom.exitGapMs, 2000, '종료 간격 ≥ 감지 간격');
  assert.equal(c.options.battleCustom.displayMs, 0);
});
