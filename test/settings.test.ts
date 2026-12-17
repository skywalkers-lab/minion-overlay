import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSettings, applySettings, DEFAULT_SETTINGS } from '../src/settings.ts';
import { STEWARDS } from '../src/logic/raceGraphics.ts';
import { TEAMS } from '../src/shared/teams.ts';
import { sniff, validSlot } from '../src/server/assetCatalog.ts';

test('settings: unknown values dropped, numbers clamped, team colours validated', () => {
  const s = sanitizeSettings({ text: { fiaLine1: 'X'.repeat(100), wordmark: 5 }, graphics: { verdictSec: 999, stewards: false }, teamColors: { redbull: '#ff00ff', nope: '#000000', ferrari: 'red' }, evil: 1 });
  assert.equal(s.text.fiaLine1.length, 40);
  assert.equal(s.text.wordmark, DEFAULT_SETTINGS.text.wordmark);
  assert.equal(s.graphics.verdictSec, 120);
  assert.deepEqual(s.teamColors, { redbull: '#FF00FF' });
  const before = TEAMS.redbull!.color;
  applySettings(s);
  assert.equal(STEWARDS.enabled, false);
  assert.equal(STEWARDS.verdictMs, 120000);
  assert.equal(TEAMS.redbull!.color, '#FF00FF');
  applySettings(sanitizeSettings({}));
  assert.equal(TEAMS.redbull!.color, before);
  assert.equal(STEWARDS.enabled, true);
});

test('asset slots: only known paths, no traversal; PNG / font sniffing', () => {
  for (const ok of ['brand/logo.png', 'teams/ferrari.png', 'drivers/VERSTAPPEN.png', 'fonts/display-bold', 'brand/sponsors/dhl.png']) assert.ok(validSlot(ok), ok);
  for (const bad of ['../x.png', 'brand/../../x.png', 'teams/nope.png', 'drivers/verstappen.png', 'fonts/evil', 'settings.json', 'brand/logo.svg']) assert.ok(!validSlot(bad), bad);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  assert.equal(sniff('brand/logo.png', png), '.png');
  assert.equal(sniff('brand/logo.png', Buffer.from('<svg></svg>')), null);
  assert.equal(sniff('fonts/display-bold', Buffer.from('OTTO....')), '.otf');
  assert.equal(sniff('fonts/display-bold', Buffer.from([0, 1, 0, 0, 0, 0])), '.ttf');
});

test('settings: layout per group and display options are sanitized', async () => {
  const { LAYOUT_GROUPS, OVERLAY_OPTIONS } = await import('../src/settings.ts');
  const s = sanitizeSettings({ layout: { tower: { on: false, x: 5000, y: -12.6, scale: 9 }, evil: { on: false } }, options: { duelStyle: 'china', onboardStyle: 'nope', photoBust: 0.1 } });
  assert.deepEqual(Object.keys(s.layout).sort(), LAYOUT_GROUPS.map((g) => g.id).sort());
  assert.deepEqual(s.layout.tower, { on: false, x: 1920, y: -13, scale: 2 });
  assert.deepEqual(s.layout.trackMap, { on: true, x: 0, y: 0, scale: 1 });
  assert.equal(s.options.duelStyle, 'china');
  assert.equal(s.options.onboardStyle, 'halo');
  assert.equal(s.options.photoBust, 0.5);
  applySettings(s);
  assert.equal(OVERLAY_OPTIONS.duelStyle, 'china');
  applySettings(sanitizeSettings({}));
  assert.equal(OVERLAY_OPTIONS.duelStyle, 'battery');
});

test('세션별 그래픽: 기본은 랩 타이머 연습·예선, 배틀은 레이스만; 끄면 엔진이 비운다', async () => {
  const { sanitizeSettings, applySettings, SESSION_SHOW } = await import('../src/settings.ts');
  const s = sanitizeSettings({ sessions: { driverId: { race: false }, bogus: { race: true } } });
  assert.deepEqual(s.sessions.lapTimer, { practice: true, quali: true, race: false });
  assert.deepEqual(s.sessions.battle, { practice: false, quali: false, race: true });
  assert.deepEqual(s.sessions.driverId, { practice: true, quali: true, race: false });
  assert.ok(!('bogus' in s.sessions));
  const { OverlayEngine } = await import('../src/engine.ts');
  const { generateMockRace } = await import('../src/mock/scenario.ts');
  applySettings(sanitizeSettings({ sessions: { battle: { race: false } } }));
  try {
    const e = new OverlayEngine();
    let any = false;
    for (const p of generateMockRace()) { e.ingest(p.data); if (p.t % 1000 === 0) { const vm = e.viewModel(); if (vm.batteryDuel || vm.battleCard || vm.battleForecast) any = true; } }
    assert.equal(any, false);
  } finally { applySettings(sanitizeSettings({})); }
  assert.equal(SESSION_SHOW.battle!.race, true);
});

test('team names: sanitized, applied to TEAMS, constructors standings use the custom name', () => {
  const s = sanitizeSettings({ teamNames: { redbull: { name: '  Oracle Red Bull\n', card: '' }, mercedes: { card: 'MERCEDES AMG PETRONAS' }, nope: { name: 'X' }, ferrari: 5 } });
  assert.deepEqual(s.teamNames, { redbull: { name: 'Oracle Red Bull' }, mercedes: { card: 'MERCEDES AMG PETRONAS' } });
  applySettings(s);
  assert.equal(TEAMS.redbull!.name, 'Oracle Red Bull');
  assert.equal(TEAMS.redbull!.cardName, undefined); // 짧은 이름만 바꾸면 카드도 그 이름
  assert.equal(TEAMS.mercedes!.name, 'Mercedes');
  assert.equal(TEAMS.mercedes!.cardName, 'MERCEDES AMG PETRONAS');
  assert.equal(TEAMS.ferrari!.custom, false);
  applySettings(sanitizeSettings({}));
  assert.equal(TEAMS.redbull!.name, 'Red Bull Racing');
  assert.equal(TEAMS.mercedes!.cardName, 'Mercedes-AMG');
  assert.equal(TEAMS.redbull!.custom, false);
});

test('settings: 방송사 로고 선택 (기본 F1 TV, 모르는 값은 기본으로) + 사용자 로고 칸', () => {
  assert.equal(sanitizeSettings({}).options.channelLogo, 'f1tv');
  assert.equal(sanitizeSettings({ options: { channelLogo: 'sky' } }).options.channelLogo, 'sky');
  assert.equal(sanitizeSettings({ options: { channelLogo: 'off' } }).options.channelLogo, 'off');
  assert.equal(sanitizeSettings({ options: { channelLogo: '../evil' } }).options.channelLogo, 'f1tv');
  assert.ok(validSlot('brand/channel-logo.png'));
});
