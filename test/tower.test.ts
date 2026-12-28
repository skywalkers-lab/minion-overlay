import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTower, defaultTowerControls } from '../src/logic/tower.ts';
import { driverCode, formatGap } from '../src/logic/format.ts';
import { encodeCarStatus, encodeEvent, encodeLapData, encodeParticipants, encodeSession, encodeSessionHistory } from '../src/mock/encode.ts';
import { ResultStatus, SafetyCarStatus, ZoneFlag } from '../src/parser/constants.ts';
import { feed, newState } from './helpers.ts';

const TRACK = 5000;
const participants = encodeParticipants([
  { name: 'VERSTAPPEN', teamId: 478, raceNumber: 3 },
  { name: 'RUSSELL', teamId: 476, raceNumber: 63 },
  { name: 'Nico Hülkenberg', teamId: 485, raceNumber: 27 },
  { name: 'ALBON', teamId: 479, raceNumber: 23 },
]);

function session(sc: number = SafetyCarStatus.None, zones: { zoneStart: number; zoneFlag: number }[] = []) {
  return encodeSession({ totalLaps: 50, trackLength: TRACK, sessionType: 15, trackId: 31, safetyCarStatus: sc, marshalZones: zones });
}

/** 인덱스 0..3. 인덱스와 순위를 일부러 섞어 둔다 */
function lapData(opts: { albOut?: boolean } = {}) {
  return encodeLapData([
    { carPosition: 2, currentLapNum: 10, gridPosition: 1, deltaToCarInFrontInMS: 700, deltaToRaceLeaderInMS: 700, totalDistance: 50_000 - 30, resultStatus: ResultStatus.Active, numPitStops: 1 },
    { carPosition: 1, currentLapNum: 10, gridPosition: 2, totalDistance: 50_000, resultStatus: ResultStatus.Active, numPitStops: 1 },
    // 선두보다 1랩 이상 뒤 (totalDistance 차이 > TRACK)
    { carPosition: 3, currentLapNum: 9, gridPosition: 6, deltaToCarInFrontInMS: 61_250, deltaToRaceLeaderInMS: 62_000, totalDistance: 50_000 - TRACK - 100, resultStatus: ResultStatus.Active, pitStatus: 1 },
    { carPosition: 4, currentLapNum: 3, gridPosition: 3, totalDistance: 12_000, resultStatus: opts.albOut ? ResultStatus.Retired : ResultStatus.Active },
  ]);
}

test('타워: 순위 정렬, 약칭, 랩 카운터', () => {
  const s = feed(newState(), session(), participants, lapData());
  const t = buildTower(s, defaultTowerControls);
  assert.equal(t.visible, true);
  assert.deepEqual(t.rows.map((r) => r.code), ['RUS', 'VER', 'HUL', 'ALB']);
  assert.deepEqual(t.rows.map((r) => r.position), [1, 2, 3, 4]);
  assert.equal(t.lap?.text, 'LAP 10 / 50');
  assert.equal(t.status, null);
  assert.equal(t.mode, 'interval');
});

test('INTERVAL 모드: 1위 Interval, 간격, 랩다운, 피트 표시', () => {
  const s = feed(newState(), session(), participants, lapData());
  const t = buildTower(s, defaultTowerControls);
  assert.deepEqual(t.rows[0]?.value, { kind: 'text', text: 'Interval' });
  assert.deepEqual(t.rows[1]?.value, { kind: 'gap', text: '+0.7', seconds: 0.7 });
  // 피트 레인 차는 간격 대신 IN PIT (VymaxCore), 타이어 글자 없음
  assert.deepEqual(t.rows[2]?.value, { kind: 'pit', text: 'IN PIT' });
  assert.equal(t.rows[2]?.tyre, null);
  assert.equal(t.rows[2]?.inPit, true);
});

test('LEADER 모드는 선두 기준 갭', () => {
  const s = feed(newState(), session(), participants, lapData());
  const t = buildTower(s, { mode: 'leader', highlightCarIndex: 0 });
  assert.equal(t.rows[1]?.value.kind === 'gap' && t.rows[1].value.text, '+0.7');
  assert.equal(t.rows[1]?.highlighted, true);
  assert.equal(t.rows[0]?.highlighted, false);
});

test('리타이어 차량은 맨 아래, OUT 표시', () => {
  const s = feed(newState(), session(), participants, lapData({ albOut: true }));
  const t = buildTower(s, defaultTowerControls);
  const last = t.rows[t.rows.length - 1]!;
  assert.equal(last.code, 'ALB');
  assert.equal(last.out, true);
  assert.deepEqual(last.value, { kind: 'text', text: 'Out' });
});

test('GAINED/LOST, PIT STOPS, NAMES 모드', () => {
  const s = feed(newState(), session(), participants, lapData());
  const gl = buildTower(s, { mode: 'gainedLost', highlightCarIndex: null });
  assert.equal(gl.modeTitle, 'GAINED / LOST');
  assert.deepEqual(gl.rows.map((r) => (r.value.kind === 'delta' ? r.value.text : '')), ['▲1', '▼1', '▲3', '▼1']);
  const ps = buildTower(s, { mode: 'pitStops', highlightCarIndex: null });
  assert.deepEqual(ps.rows.map((r) => (r.value.kind === 'count' ? r.value.count : -1)), [1, 1, 0, 0]);
  const nm = buildTower(s, { mode: 'names', highlightCarIndex: null });
  assert.equal(nm.rows[2]?.displayName, 'HULKENBERG');
});

test('포메이션 랩: 상태 띠 + auto 모드는 STARTING TYRES', () => {
  const s = feed(newState(), session(SafetyCarStatus.FormationLap), participants, lapData(), encodeCarStatus([{ visualTyreCompound: 17 }, { visualTyreCompound: 16 }]));
  const t = buildTower(s, defaultTowerControls);
  assert.equal(t.status?.label, 'FORMATION LAP');
  assert.equal(t.mode, 'startingTyres');
  assert.equal(t.modeTitle, 'STARTING TYRES');
  // 인덱스 1(RUS)=SOFT, 인덱스 0(VER)=MEDIUM. Car Status 관측값이라 estimated
  assert.deepEqual(t.rows[0]?.value, { kind: 'tyre', letter: 'S', label: 'SOFT', ageLaps: null, estimated: true });
  assert.equal(t.rows[1]?.value.kind === 'tyre' && t.rows[1].value.label, 'MEDIUM');
});

test('시작 타이어: Session History 첫 스틴트가 있으면 received로 덮어씀', () => {
  const s = feed(
    newState(),
    session(SafetyCarStatus.FormationLap),
    participants,
    lapData(),
    encodeCarStatus([{ visualTyreCompound: 17 }]),
    encodeSessionHistory({ carIdx: 0, stints: [{ endLap: 20, visual: 18 }, { endLap: 255, visual: 17 }] }),
  );
  const t = buildTower(s, { mode: 'startingTyres', highlightCarIndex: null });
  const ver = t.rows.find((r) => r.code === 'VER');
  assert.deepEqual(ver?.value, { kind: 'tyre', letter: 'H', label: 'HARD', ageLaps: null, estimated: false });
});

test('세이프티카: 출동 → 복귀 중(ENDING) → 해제', () => {
  const s = feed(newState(), session(SafetyCarStatus.Full), participants, lapData(), encodeEvent({ code: 'SCAR', safetyCarType: 1, eventType: 0 }));
  assert.equal(buildTower(s, defaultTowerControls).status?.kind, 'safetyCar');
  feed(s, encodeEvent({ code: 'SCAR', safetyCarType: 1, eventType: 1 }));
  const ending = buildTower(s, defaultTowerControls).status;
  assert.equal(ending?.kind, 'safetyCarEnding');
  assert.equal(ending?.sublabel, 'ENDING');
  // Returned 이벤트가 Session 패킷보다 먼저 와도 SAFETY CAR로 되돌아가지 않는다
  feed(s, encodeEvent({ code: 'SCAR', safetyCarType: 1, eventType: 2 }), session(SafetyCarStatus.Full));
  assert.equal(buildTower(s, defaultTowerControls).status?.kind, 'safetyCarEnding');
  feed(s, session(SafetyCarStatus.None));
  assert.equal(buildTower(s, defaultTowerControls).status, null);
});

test('VSC와 레드 플래그', () => {
  const s = feed(newState(), session(SafetyCarStatus.Virtual), participants, lapData());
  assert.equal(buildTower(s, defaultTowerControls).status?.label, 'VIRTUAL SAFETY CAR');
  feed(s, encodeEvent({ code: 'RDFL' }));
  assert.equal(buildTower(s, defaultTowerControls).status?.kind, 'redFlag');
  feed(s, encodeEvent({ code: 'LGOT' }));
  assert.equal(buildTower(s, defaultTowerControls).status?.kind, 'vsc');
});

test('옐로 플래그: 마샬 존 위치로 섹터 계산', () => {
  const s = feed(newState(), session(SafetyCarStatus.None, [{ zoneStart: 0.1, zoneFlag: ZoneFlag.Green }, { zoneStart: 0.5, zoneFlag: ZoneFlag.Yellow }]), participants, lapData());
  // 섹터 경계를 모르면 섹터 계산 불가 → sublabel 없음
  const st = buildTower(s, defaultTowerControls).status;
  assert.equal(st?.label, 'YELLOW FLAG');
  assert.equal(st?.sublabel, null);
  // 섹터 경계가 있으면 0.5 * 5000 = 2500m → 섹터 2
  feed(s, encodeSession({ totalLaps: 50, trackLength: TRACK, sessionType: 15, trackId: 31, safetyCarStatus: 0, sector2LapDistanceStart: 1800, sector3LapDistanceStart: 3400, marshalZones: [{ zoneStart: 0.5, zoneFlag: ZoneFlag.Yellow }, { zoneStart: 0.9, zoneFlag: ZoneFlag.Yellow }] }));
  assert.equal(buildTower(s, defaultTowerControls).status?.sublabel, 'SECTOR 2 · SECTOR 3');
});

test('세션 UID가 바뀌면 상태 초기화', () => {
  const s = feed(newState(), session(), participants, lapData());
  assert.equal(buildTower(s, defaultTowerControls).rows.length, 4);
  feed(s, encodeSession({ sessionUID: 2n, totalLaps: 50, trackLength: TRACK, sessionType: 15, trackId: 31, safetyCarStatus: 0 }));
  assert.equal(buildTower(s, defaultTowerControls).rows.length, 0);
});

test('포맷: 간격과 약칭', () => {
  assert.equal(formatGap(700), '+0.7');
  assert.equal(formatGap(13_049), '+13.0');
  assert.equal(formatGap(62_340), '+1:02.3');
  assert.equal(driverCode('Nico Hülkenberg'), 'HUL');
  assert.equal(driverCode('VERSTAPPEN'), 'VER');
});

test('간격 모드 행에는 현재 타이어 글자, 다른 모드와 OUT에는 없음', () => {
  const s = feed(newState(), session(), participants, lapData({ albOut: true }),
    encodeCarStatus([{ visualTyreCompound: 17 }, { visualTyreCompound: 16 }, { visualTyreCompound: 18 }, { visualTyreCompound: 16 }]));
  const t = buildTower(s, defaultTowerControls);
  // 3번째 차는 피트 레인이라 타이어 글자 없음 (VymaxCore RaceTyres는 피트 레인에서 숨김)
  assert.deepEqual(t.rows.map((r) => r.tyre?.letter ?? null), ['S', 'M', null, null]);
  const p = buildTower(s, { mode: 'pitStops', highlightCarIndex: null });
  assert.equal(p.rows.every((r) => r.tyre === null), true);
});

test('에셋 분류: 공식 서체·팀 로고 파일 이름 → 로컬 에셋 경로', async () => {
  const { classifyAsset } = await import('../scripts/import-assets.ts');
  assert.equal(classifyAsset('/x/Formula1 Display-Bold.otf')?.target, 'fonts/display-bold.otf');
  assert.equal(classifyAsset('/x/Renders/Background_Animation.mp4')?.target, 'bg/background.mp4');
  assert.equal(classifyAsset('/x/Renders/Fastest_Lap.mp4'), null);
  assert.equal(classifyAsset('/x/Formula1-Display-Black.otf')?.target, 'fonts/display-black.otf');
  assert.equal(classifyAsset('/x/ChakraPetch-BoldItalic.ttf')?.target, 'fonts/number-bold-italic.ttf');
  assert.equal(classifyAsset('/x/ChakraPetch-Bold.ttf')?.target, 'fonts/number-bold.ttf');
  assert.equal(classifyAsset('/x/Photos/George Russell.png')?.target, 'drivers/RUSSELL.png');
  assert.equal(classifyAsset('/x/Photos/Nico Hülkenberg.png')?.target, 'drivers/HULKENBERG.png');
  assert.equal(classifyAsset('/x/Photos/F1 Logo.png')?.target, 'brand/logo.png');
  assert.equal(classifyAsset('/x/Formula1-Display-Regular-Alt.otf'), null);
  assert.equal(classifyAsset('/x/KHInterferenceTRIAL-Regular.otf')?.target, 'fonts/position-regular.otf');
  assert.equal(classifyAsset('/x/KHInterferenceTRIAL-Light.otf')?.target, 'fonts/position-light.otf');
  assert.equal(classifyAsset('/x/2025racingbullslogowhite.png')?.target, 'teams/rb.png');
  assert.equal(classifyAsset('/x/2025redbullracinglogo.png')?.target, 'teams/redbull.png');
  assert.equal(classifyAsset('/x/Generic/F1 Logo.png')?.target, 'brand/logo.png');
  assert.equal(classifyAsset('/x/Hamilton-2.png'), null);
  const a = classifyAsset('/x/2026audilogowhite.png')!, b = classifyAsset('/x/2026audilogo.png')!;
  assert.ok(a.score > b.score);
});

test('에셋 분류: Team Logos 폴더 정리본 우선, F2 제외', async () => {
  const { classifyAsset } = await import('../scripts/import-assets.ts');
  assert.equal(classifyAsset('/h/Team Logos/Red Bull.png')?.target, 'teams/redbull.png');
  assert.equal(classifyAsset('/h/Team Logos/RB.png')?.target, 'teams/rb.png');
  assert.equal(classifyAsset('/h/Team Logos/Aston Martin.png')?.target, 'teams/aston.png');
  assert.equal(classifyAsset('/h/Team Logos/F2/Campos.png'), null);
  assert.equal(classifyAsset('/h/Photos/Tag Heuer Logo.png')?.target, 'brand/timing-sponsor.png');
  assert.equal(classifyAsset('/h/Team Logos/FIA Logo.png')?.target, 'brand/fia.png');
  assert.equal(classifyAsset('/h/sponser/Aramco_wei.png')?.target, 'brand/speed-sponsor.png');
  assert.equal(classifyAsset('/h/Photos/Fastest Lap Icon.png')?.target, 'brand/fastest-icon.png');
  assert.equal(classifyAsset('/h/Design/Halo Design 1.png')?.target, 'design/halo-1.png');
  assert.equal(classifyAsset('/h/Design/Halo Design 2.png')?.target, 'design/halo-2.png');
  assert.equal(classifyAsset('/h/sponser/aws.png')?.target, 'brand/sponsors/aws.png');
  assert.equal(classifyAsset('/h/sponser/dhl_logo.png')?.target, 'brand/sponsors/dhl.png');
  assert.equal(classifyAsset('/h/sponser/Crypto.com_logo.svg.png')?.target, 'brand/sponsors/crypto.png');
  assert.ok(classifyAsset('/h/Team Logos/Audi.png')!.score > classifyAsset('/x/2026audilogowhite.png')!.score);
});

test('행 확장 카드 규칙: 운영자 강조만, 온보드(헤일로)를 켜는 것만으로는 없음', async () => {
  const { featuredCar } = await import('../src/logic/tower.ts');
  const { createRaceState } = await import('../src/state/raceState.ts');
  const st = createRaceState();
  assert.equal(featuredCar(st, { mode: 'auto', highlightCarIndex: null }), null);
  assert.deepEqual(featuredCar(st, { mode: 'auto', highlightCarIndex: 4 }), { carIndex: 4, reason: 'highlight' });
  st.playerCarIndex = 7;
  assert.deepEqual(featuredCar(st, { mode: 'auto', highlightCarIndex: null, onboard: true }), null);
  assert.deepEqual(featuredCar(st, { mode: 'auto', highlightCarIndex: 3, onboard: true }), { carIndex: 3, reason: 'highlight' });
  // 온보드 중에도 랩 이벤트 카드는 그 차 그대로 (예전에는 온보드 기준 차가 가렸다)
  assert.deepEqual(featuredCar(st, { mode: 'auto', highlightCarIndex: null, onboard: true }, { carIndex: 5, reason: 'p1' }), { carIndex: 5, reason: 'p1' });
});

test('퀄리·연습 오른쪽 탭: 피트·차고는 P, 시계 0 뒤 랩을 마치면 체커기', async () => {
  const { sideTag } = await import('../src/logic/tower.ts');
  const { DriverStatus } = await import('../src/state/lapTiming.ts');
  const mk = (timeLeft: number) => ({ session: { sessionTimeLeft: timeLeft } }) as never;
  const car = (driverStatus: number, pitStatus = 0, resultStatus = 2) => ({ lap: { driverStatus, pitStatus, resultStatus } }) as never;
  assert.equal(sideTag(mk(300), car(DriverStatus.FlyingLap)), null);
  assert.equal(sideTag(mk(300), car(DriverStatus.InGarage)), 'pit');
  assert.equal(sideTag(mk(300), car(DriverStatus.OutLap, 1)), 'pit');
  assert.equal(sideTag(mk(0), car(DriverStatus.FlyingLap)), null); // 마지막 랩 진행 중
  assert.equal(sideTag(mk(0), car(DriverStatus.InLap)), 'flag');
  assert.equal(sideTag(mk(0), car(DriverStatus.InGarage)), 'flag');
});

test('배지 줄 (VymaxCore 순위표): 최고 랩 보라, 페널티 ! + 초, 경고는 늘어난 뒤 잠시', async () => {
  const { WarningTracker } = await import('../src/logic/tower.ts');
  const s = feed(newState(), session(), participants, lapData(), encodeEvent({ code: 'FTLP', vehicleIdx: 0, lapTime: 91.2 }));
  const wt = new WarningTracker();
  let t = buildTower(s, defaultTowerControls, wt.update(s));
  assert.deepEqual(t.rows.find((r) => r.code === 'VER')!.badges, [{ kind: 'fastest' }]);
  assert.deepEqual(t.rows.find((r) => r.code === 'RUS')!.badges, []);
  // RUSSELL(인덱스 1) 경고 1 → 노랑 !, ALBON(3) 5초 페널티
  feed(s, encodeLapData([
    { carPosition: 2, currentLapNum: 10, totalDistance: 49_970, resultStatus: ResultStatus.Active },
    { carPosition: 1, currentLapNum: 10, totalDistance: 50_000, resultStatus: ResultStatus.Active, totalWarnings: 1 },
    { carPosition: 3, currentLapNum: 9, totalDistance: 44_900, resultStatus: ResultStatus.Active },
    { carPosition: 4, currentLapNum: 3, totalDistance: 12_000, resultStatus: ResultStatus.Active, penalties: 5 },
  ]));
  t = buildTower(s, defaultTowerControls, wt.update(s));
  assert.deepEqual(t.rows.find((r) => r.code === 'RUS')!.badges, [{ kind: 'warning' }]);
  assert.deepEqual(t.rows.find((r) => r.code === 'ALB')!.badges, [{ kind: 'penalty' }]);
});

test('레이스 자동 순환: INTERVAL → 이름 → GAINED/LOST → 이름 → LEADER → 이름 → CURRENT TYRE → 이름', async () => {
  const { rotationMode, RACE_ROTATION } = await import('../src/logic/tower.ts');
  const seq: string[] = [];
  let t = 0;
  for (const [, s] of RACE_ROTATION) { seq.push(rotationMode(t + 1)); t += s; }
  assert.deepEqual(seq, ['interval', 'names', 'gainedLost', 'names', 'leader', 'names', 'currentTyre', 'names']);
  assert.equal(rotationMode(t + 1), 'interval'); // 한 바퀴 뒤 다시 처음
});

test('pit phase: a green-flag pit entry shows PIT STOPS two minutes later for 30 s, with cooldown (Mexico)', async () => {
  const { PitPhaseTracker, PIT_PHASE_COOLDOWN_S } = await import('../src/logic/tower.ts');
  const mk = (time: number, pit: number) => ({
    sessionTime: time,
    session: { sessionType: 15, safetyCarStatus: 0 },
    cars: [
      { index: 0, lap: { carPosition: 1, currentLapNum: 27, pitStatus: 0, resultStatus: 2 } },
      { index: 1, lap: { carPosition: 2, currentLapNum: 27, pitStatus: pit, resultStatus: 2 } },
    ],
  }) as any;
  const t = new PitPhaseTracker();
  assert.equal(t.update(mk(1000, 0)), null);
  assert.equal(t.update(mk(1001, 1)), null);
  assert.equal(t.update(mk(1060, 0)), null);
  assert.equal(t.update(mk(1125, 0)), 'pitStops');
  assert.equal(t.update(mk(1160, 0)), null);
  assert.equal(t.update(mk(1210, 1)), null); // cooldown
  t.update(mk(1220, 0));
  t.update(mk(1001 + PIT_PHASE_COOLDOWN_S, 1));
  assert.equal(t.update(mk(1001 + PIT_PHASE_COOLDOWN_S + 125, 0)), 'pitStops');
});

test('순위가 바뀌는 순간 게임이 보내는 간격 0은 직전 값을 유지 (+0.000 방지)', () => {
  const s = feed(newState(), session(), participants, lapData());
  feed(s, encodeLapData([
    { carPosition: 2, currentLapNum: 10, deltaToCarInFrontInMS: 0, deltaToRaceLeaderInMS: 0, resultStatus: ResultStatus.Active },
    { carPosition: 1, currentLapNum: 10, resultStatus: ResultStatus.Active },
    { carPosition: 3, currentLapNum: 9, deltaToCarInFrontInMS: 61_250, deltaToRaceLeaderInMS: 62_000, resultStatus: ResultStatus.Active },
    { carPosition: 4, currentLapNum: 3, resultStatus: ResultStatus.Active },
  ]));
  assert.equal(s.cars[0]!.lap!.deltaToCarInFrontInMS, 700);
  assert.equal(s.cars[1]!.lap!.deltaToCarInFrontInMS, 0); // 선두는 그대로 0
});

test('연습·퀄리 시작 후 아무도 차고를 안 나가면 로고 + 시계만 (목록 0행)', async () => {
  const { DriverStatus } = await import('../src/state/lapTiming.ts');
  const prac = encodeSession({ totalLaps: 0, trackLength: TRACK, sessionType: 1, trackId: 31, safetyCarStatus: 0, sessionTimeLeft: 3600 });
  const laps = (out: boolean) => encodeLapData([0, 1, 2, 3].map((i) => ({ carPosition: i + 1, currentLapNum: 1, resultStatus: ResultStatus.Active,
    driverStatus: out && i === 2 ? DriverStatus.OutLap : DriverStatus.InGarage })));
  const s = feed(newState(), prac, participants, laps(false));
  let t = buildTower(s, defaultTowerControls);
  assert.equal(t.visible, true);
  assert.equal(t.rows.length, 0);
  feed(s, laps(true));
  t = buildTower(s, defaultTowerControls);
  assert.equal(t.rows.length, 4);
});
