/**
 * 공통 Race State ↔ 기존 오버레이의 RaceState(게임 UDP 모양) 변환.
 *
 * 기존 순위표·카드 로직은 RaceState를 읽는다. 같은 로직과 그래픽을 그대로 쓰려고 공통 상태를 이 모양으로 옮긴다.
 * UDP 구조에는 '없음'이 없어서(0이 곧 모름) 없는 값은 눈에 띄는 값으로 채우고, 화면으로 나가기 전에 vm.ts가 공통 상태를 보고 비운다.
 *
 * 차 번호(carIndex)는 로스터의 참가 순서로 정해지고 순위가 바뀌어도 그대로다.
 */
import { PitStatus, ResultStatus, SafetyCarStatus, VisualCompound, MAX_CARS } from '../parser/constants.ts';
import type { LapData, ParticipantData, SessionPacket } from '../parser/types.ts';
import { createRaceState, type CarState, type RaceState } from '../state/raceState.ts';
import { bestLap, DriverStatus, emptyTiming, type LapRecord } from '../state/lapTiming.ts';
import { ERS_MAX_J } from '../logic/onboard.ts';
import { setRosterNames, type RosterName } from '../shared/drivers.ts';
import { CUSTOM_TEAM_BASE, setCustomTeams, TEAMS, type TeamInfo } from '../shared/teams.ts';
import type { CommonRaceState } from './derive.ts';
import type { FieldKey } from './fields.ts';
import { broadcastText, type EntryId, type Participant, type Team, type TeamId } from './roster.ts';
import type { DriverCells } from './store.ts';
import { flicksToMs, flicksToSec, type Flicks } from './time.ts';
import { cell, numOf, strOf, type Cell, type Scalar } from './values.ts';

/** 모르는 간격. 배틀로 오해받지 않게 아주 큰 값 (0이면 '바로 뒤'가 된다) */
export const UNKNOWN_GAP_MS = 900_000_000;

const TYRE_CODE: Record<string, number> = { S: VisualCompound.Soft, M: VisualCompound.Medium, H: VisualCompound.Hard, I: VisualCompound.Inter, W: VisualCompound.Wet };
const TYRE_LETTER: Record<number, string> = Object.fromEntries(Object.entries(TYRE_CODE).map(([k, v]) => [v, k]));
const RESULT: Record<string, number> = { active: ResultStatus.Active, finished: ResultStatus.Finished, retired: ResultStatus.Retired, dsq: ResultStatus.Disqualified, dns: ResultStatus.NotClassified, nc: ResultStatus.NotClassified };
const RESULT_NAME: Record<number, string> = { [ResultStatus.Active]: 'active', [ResultStatus.Finished]: 'finished', [ResultStatus.DidNotFinish]: 'retired', [ResultStatus.Disqualified]: 'dsq', [ResultStatus.NotClassified]: 'nc', [ResultStatus.Retired]: 'retired' };
const PIT: Record<string, number> = { track: PitStatus.None, lane: PitStatus.Pitting, box: PitStatus.InPitArea };
const RUN: Record<string, number> = { garage: DriverStatus.InGarage, flying: DriverStatus.FlyingLap, in: DriverStatus.InLap, out: DriverStatus.OutLap, track: DriverStatus.OnTrack };
const nameOf = (m: Record<string, number>, v: number) => Object.keys(m).find((k) => m[k] === v) ?? null;

/** 규정: 헤일로 아래 호의 칸(DRS / 직선 모드)과 액티브 에어로 표시가 달라진다 */
export type Rules = 'drs' | 'aero2026';
/** 팀을 정하지 않은 참가자: 'Unknown' 글자 대신 빈 팀 이름과 회색 */
const NO_TEAM = CUSTOM_TEAM_BASE + 9_999;
export const NO_TEAM_KEY = 'c-none';

const emptyLap = (): LapData => ({
  lastLapTimeInMS: 0, currentLapTimeInMS: 0, sector1TimeInMS: 0, sector2TimeInMS: 0, deltaToCarInFrontInMS: UNKNOWN_GAP_MS, deltaToRaceLeaderInMS: UNKNOWN_GAP_MS,
  lapDistance: 0, totalDistance: 0, safetyCarDelta: 0, carPosition: 0, currentLapNum: 0, pitStatus: 0, numPitStops: 0, sector: 0, currentLapInvalid: 0, penalties: 0,
  totalWarnings: 0, cornerCuttingWarnings: 0, numUnservedDriveThroughPens: 0, numUnservedStopGoPens: 0, gridPosition: 0, driverStatus: DriverStatus.OnTrack, resultStatus: ResultStatus.Active,
  pitLaneTimerActive: 0, pitLaneTimeInLaneInMS: 0, pitStopTimerInMS: 0, pitStopShouldServePen: 0, speedTrapFastestSpeed: 0, speedTrapFastestLap: 0,
});

/** 기존 구조의 차 한 대에 값 하나를 쓴다 (실시간 덮어쓰기와 변환이 같이 쓴다). car의 묶음은 복사본이어야 한다 */
export function writeLegacy(car: CarState, k: FieldKey, v: Scalar, trackLength: number, rules: Rules): void {
  const lap = car.lap ?? (car.lap = emptyLap());
  const n = typeof v === 'number' ? v : 0;
  const status = () => (car.status ??= { ersStoreEnergy: 0, pitLimiterStatus: 0, drsAllowed: 0, actualTyreCompound: 0, visualTyreCompound: 0, tyresAgeLaps: undefined as never, vehicleFiaFlags: 0 });
  const tel = () => (car.telemetry ??= { speed: 0, throttle: 0, steer: 0, brake: 0, gear: 0, engineRPM: 0, drs: 0, revLightsPercent: 0 });
  const tel2 = () => (car.telemetry2 ??= { activeAeroMode: 0, activeAeroAvailable: 0, overtakeAvailable: 0, overtakeActive: 0, regulations2026: rules === 'aero2026' ? 1 : 0 });
  switch (k) {
    case 'position': lap.carPosition = n; break;
    case 'grid': lap.gridPosition = n; break;
    case 'gap': lap.deltaToRaceLeaderInMS = Math.round(n); break;
    case 'interval': lap.deltaToCarInFrontInMS = Math.round(n); break;
    case 'lastLap': lap.lastLapTimeInMS = Math.round(n); break;
    case 'lapTime': lap.currentLapTimeInMS = Math.round(n); break;
    case 's1': lap.sector1TimeInMS = Math.round(n); break;
    case 's2': lap.sector2TimeInMS = Math.round(n); break;
    case 'lap': lap.currentLapNum = n; break;
    case 'bestLap': {
      // 최고 랩은 기록 이력에서 읽으므로 이력의 그 랩을 고친다
      const t = (car.timing = { ...car.timing, history: [...car.timing.history] });
      const i = t.bestLapNum > 0 ? t.bestLapNum - 1 : Math.max(0, t.history.length - 1);
      t.history[i] = { ...(t.history[i] ?? { lapNum: i + 1, s1: 0, s2: 0, s3: 0, valid: true }), lapMs: Math.round(n) } as LapRecord;
      t.bestLapNum = i + 1;
      break;
    }
    case 'tyre': status().visualTyreCompound = TYRE_CODE[String(v)] ?? 0; break;
    case 'tyreAge': status().tyresAgeLaps = n; break;
    case 'startTyre': if (TYRE_CODE[String(v)]) car.startingTyre = { visualCompound: TYRE_CODE[String(v)]!, source: 'received' }; break;
    case 'pitStops': lap.numPitStops = n; break;
    case 'pitStatus': lap.pitStatus = PIT[String(v)] ?? 0; break;
    case 'status': lap.resultStatus = RESULT[String(v)] ?? ResultStatus.Active; break;
    case 'driverStatus': lap.driverStatus = RUN[String(v)] ?? DriverStatus.OnTrack; break;
    case 'penalty': lap.penalties = Math.round(n); break;
    case 'driveThrough': lap.numUnservedDriveThroughPens = n; break;
    case 'stopGo': lap.numUnservedStopGoPens = n; break;
    case 'warnings': lap.totalWarnings = n; break;
    case 'distance': lap.totalDistance = n; break;
    case 'trackPos': lap.lapDistance = (((n % 100) + 100) % 100 / 100) * (trackLength > 0 ? trackLength : 1000); break;
    case 'speed': tel().speed = Math.round(n); break;
    case 'gear': tel().gear = n; break;
    case 'rpm': tel().engineRPM = Math.round(n); break;
    case 'throttle': tel().throttle = n / 100; break;
    case 'brake': tel().brake = n / 100; break;
    case 'ers': status().ersStoreEnergy = (n / 100) * ERS_MAX_J; break;
    case 'ersMode': status().ersDeployMode = n; break;
    case 'aero': if (rules === 'drs') { tel().drs = n; status().drsAllowed = n ? 1 : status().drsAllowed; } else tel2().activeAeroMode = n; break;
    case 'overtakeMode': tel2().overtakeActive = n; break;
    // 기존 구조에 자리가 없는 항목 (공통 상태에서 바로 읽는다)
    case 's3': case 'lapsDown': case 'investigation': case 'overtakesMade': case 'overtakesLost': case 'trapSpeed': break;
  }
}

const SC: Record<string, number> = { none: SafetyCarStatus.None, sc: SafetyCarStatus.Full, scEnding: SafetyCarStatus.Full, vsc: SafetyCarStatus.Virtual, vscEnding: SafetyCarStatus.Virtual, formation: SafetyCarStatus.FormationLap };
const WEATHER = ['clear', 'lightCloud', 'overcast', 'lightRain', 'heavyRain', 'storm'];

/** 로스터 → 기존 로직이 쓰는 번호·이름 표. install()을 불러야 teamInfo·displaySurname이 로스터를 쓴다 */
export class RosterBridge {
  readonly index = new Map<EntryId, number>();
  readonly entries: EntryId[] = [];
  readonly teamNumber = new Map<TeamId, number>();
  readonly names = new Map<string, RosterName>();
  /** entryId → 참가자 이름 열쇠 (RaceState.participant.name) */
  readonly nameKey = new Map<EntryId, string>();
  readonly teamInfos = new Map<number, TeamInfo>();

  constructor(participants: readonly Participant[], teams: readonly Team[]) {
    teams.forEach((t, i) => {
      const id = CUSTOM_TEAM_BASE + i;
      this.teamNumber.set(t.id, id);
      const preset = t.logo?.startsWith('team:') ? t.logo.slice(5) : null;
      this.teamInfos.set(id, { key: preset && TEAMS[preset] && teams.filter((x) => x.logo === t.logo).length === 1 ? preset : `c-${t.id}`, name: t.name, ...(t.longName ? { cardName: t.longName } : {}), color: t.color, custom: true });
    });
    this.teamInfos.set(NO_TEAM, { key: NO_TEAM_KEY, name: '', color: '#8a8a94', custom: true });
    const seen = new Map<string, number>();
    participants.forEach((p, i) => {
      this.index.set(p.entryId, i);
      this.entries.push(p.entryId);
      let last = broadcastText(p.lastName);
      // 같은 성이 여럿이면(KIM, KIM) 보이지 않는 글자로 구분한다: 글자는 같아 보이고 사진은 서로 섞이지 않는다
      const n = seen.get(last) ?? 0;
      seen.set(last, n + 1);
      if (n) last += '\u200b'.repeat(n);
      const key = `${p.firstName} ${p.lastName}\u0000${p.entryId}`;
      this.nameKey.set(p.entryId, key);
      this.names.set(key, { first: p.firstName, last, code: p.code });
    });
  }

  install(): void { setCustomTeams(this.teamInfos); setRosterNames(this.names); }
  static uninstall(): void { setCustomTeams(new Map()); setRosterNames(new Map()); }

  participant(p: Participant): ParticipantData {
    return { aiControlled: 0, driverId: 0, networkId: 0, teamId: (p.teamId !== null ? this.teamNumber.get(p.teamId) : undefined) ?? NO_TEAM, myTeam: 0, raceNumber: p.number ?? 0, nationality: 0, name: this.nameKey.get(p.entryId)!, yourTelemetry: 1, showOnlineNames: 1, techLevel: 0, platform: 0, numColours: 0, liveryColours: [] };
  }

  /** 공통 상태 → 기존 RaceState */
  toState(r: CommonRaceState, uid: bigint, rules: Rules, elapsed: (from: Flicks, to: Flicks) => number = (a, b) => flicksToMs(b - a)): RaceState {
    const s = createRaceState();
    const now = flicksToSec(r.now);
    const L = r.circuit?.length ?? 0;
    const g = (c: Cell | undefined, def: number) => numOf(c) ?? def;
    s.sessionUID = uid;
    s.sessionTime = now;
    s.packetFormat = rules === 'drs' ? 2025 : 2026;
    const sc = strOf(r.session.safetyCar) ?? 'none';
    const header = { packetFormat: s.packetFormat, gameYear: 0, gameMajorVersion: 0, gameMinorVersion: 0, packetVersion: 0, packetId: 1, sessionUID: uid, sessionTime: now, frameIdentifier: 0, overallFrameIdentifier: 0, playerCarIndex: 255, secondaryPlayerCarIndex: 255 };
    s.session = {
      header, weather: Math.max(0, WEATHER.indexOf(strOf(r.session.weather) ?? 'clear')), trackTemperature: g(r.session.trackTemp, 0), airTemperature: g(r.session.airTemp, 0),
      totalLaps: g(r.session.totalLaps, 0), trackLength: L, sessionType: g(r.session.sessionType, 15), trackId: r.circuit?.trackId ?? -1, formula: 0,
      // 모르는 남은 시간을 0으로 두면 '세션 끝'이 되므로 하루로 둔다 (시계 글자는 vm.ts가 비운다)
      sessionTimeLeft: g(r.session.timeLeft, 86_400), sessionDuration: 0, pitSpeedLimit: 0, gamePaused: 0, isSpectating: 0, spectatorCarIndex: 255, marshalZones: [], safetyCarStatus: SC[sc] ?? 0, networkGame: 0,
      pitStopWindowIdealLap: 0, pitStopWindowLatestLap: 0, pitStopRejoinPosition: 0, numSafetyCarPeriods: 0, numVirtualSafetyCarPeriods: 0, numRedFlagPeriods: 0,
      sector2LapDistanceStart: r.circuit?.sector2 ?? 0, sector3LapDistanceStart: r.circuit?.sector3 ?? 0,
    } satisfies SessionPacket;
    s.safetyCarPhase = sc === 'sc' || sc === 'vsc' ? 'deployed' : sc.endsWith('Ending') ? 'returning' : null;
    s.safetyCarSince = sc === 'sc' ? flicksToSec(r.session.safetyCar?.t ?? r.now) : null;
    s.redFlag = { active: strOf(r.session.flag) === 'red', clearedBy: null };
    s.sessionPacketAt = now;
    s.numActiveCars = this.entries.length;
    while (s.cars.length < this.entries.length) s.cars.push({ index: s.cars.length, lap: null, participant: null, status: null, startingTyre: null, retirementReason: null, timing: emptyTiming(), telemetry: null, telemetry2: null, motion: null, motionAt: null });
    r.classification.forEach((e, i) => {
      const ci = this.index.get(e), p = r.participants[e];
      if (ci === undefined || !p) return;
      const c = r.driverStates[e]!;
      const car = s.cars[ci]!;
      car.participant = this.participant(p);
      car.lap = { ...emptyLap(), carPosition: i + 1 };
      const hist = (r.laps[e] ?? []).filter((l) => l.ms !== null);
      if (hist.length) car.timing = { ...car.timing, history: hist.map((l, k) => ({ lapNum: k + 1, lapMs: l.ms!, s1: l.s1 ?? 0, s2: l.s2 ?? 0, s3: l.s3 ?? 0, valid: l.valid })) };
      // 방금 끝낸 랩 (퀄리 순위표의 '새 기록' 색). 시각은 그 기록을 넣은 때
      const fin = hist[hist.length - 1];
      if (fin) car.timing.lastFinished = { lapNum: hist.length, lapMs: fin.ms!, s1: fin.s1 ?? 0, s2: fin.s2 ?? 0, s3: fin.s3 ?? 0, valid: fin.valid, flying: true, sessionTime: now - elapsed(fin.t, r.now) / 1000 };
      for (const k of Object.keys(c) as FieldKey[]) { const v = c[k]!.v; if (v !== null && k !== 'position') writeLegacy(car, k, v, L, rules); }
      const pos = numOf(c.trackPos);
      if (pos !== null) { car.motion = { worldPositionX: 1, worldPositionY: 0, worldPositionZ: 1, yaw: 0 }; car.motionAt = now; car.lap.sector = sectorOf(pos, r.circuit); }
      const trap = numOf(c.trapSpeed);
      if (trap !== null) s.speedTraps.set(ci, { speed: trap, sessionTime: now });
    });
    const fl = strOf(r.session.fastestLapEntry), fi = fl ? this.index.get(fl) : undefined;
    if (fi !== undefined) s.fastestLap = { carIndex: fi, lapTime: (numOf(r.session.fastestLapMs) ?? 0) / 1000, sessionTime: now };
    const focus = r.focusedDriver ? this.index.get(r.focusedDriver) : undefined;
    s.playerCarIndex = focus ?? 255;
    return s;
  }
}

/** 트랙 위치(%) → 섹터 0–2. 섹터 경계를 모르면 3등분 */
export function sectorOf(pos: number, c: { length: number; sector2: number; sector3: number } | null): 0 | 1 | 2 {
  const a = c && c.length > 0 && c.sector2 > 0 ? (c.sector2 / c.length) * 100 : 100 / 3;
  const b = c && c.length > 0 && c.sector3 > 0 ? (c.sector3 / c.length) * 100 : 200 / 3;
  return pos < a ? 0 : pos < b ? 1 : 2;
}

// ───────── 게임 상태 → 공통 값 ─────────

/** 실시간 상태에서 차 한 대의 값을 읽는다. 게임이 0으로 '아직 없음'을 나타내는 칸은 없음으로 둔다 */
export function readLive(state: RaceState, carIndex: number): DriverCells {
  const car = state.cars[carIndex];
  const lap = car?.lap;
  if (!car || !lap) return {};
  const live = (v: Scalar | null | undefined): Cell => cell(v ?? null, 'live');
  const pos = (v: number): number | null => (v > 0 ? v : null);
  const L = state.session?.trackLength ?? 0;
  const st = car.status, t = car.telemetry, t2 = car.telemetry2;
  const p1 = lap.carPosition === 1;
  const best = car.timing ? bestLap(car.timing) : null;
  const lead = state.cars.find((c) => c.lap?.carPosition === 1)?.lap;
  const down = lead ? Math.max(0, lead.currentLapNum - lap.currentLapNum - (lead.lapDistance < lap.lapDistance ? 1 : 0)) : 0;
  const trap = state.speedTraps.get(carIndex);
  const restricted = car.participant?.yourTelemetry === 0;
  return {
    position: live(pos(lap.carPosition)), grid: live(pos(lap.gridPosition)),
    gap: live(p1 ? 0 : pos(lap.deltaToRaceLeaderInMS)), interval: live(p1 ? null : pos(lap.deltaToCarInFrontInMS)), lapsDown: live(down),
    lastLap: live(pos(lap.lastLapTimeInMS)), bestLap: live(best?.lapMs), s1: live(pos(lap.sector1TimeInMS)), s2: live(pos(lap.sector2TimeInMS)),
    lap: live(lap.currentLapNum), lapTime: live(pos(lap.currentLapTimeInMS)),
    tyre: live(TYRE_LETTER[st?.visualTyreCompound ?? -1]), tyreAge: live(st?.tyresAgeLaps), startTyre: live(TYRE_LETTER[car.startingTyre?.visualCompound ?? -1]),
    pitStops: live(lap.numPitStops), pitStatus: live(nameOf(PIT, lap.pitStatus)), status: live(RESULT_NAME[lap.resultStatus]), driverStatus: live(nameOf(RUN, lap.driverStatus)),
    penalty: live(lap.penalties), driveThrough: live(lap.numUnservedDriveThroughPens), stopGo: live(lap.numUnservedStopGoPens), warnings: live(lap.totalWarnings),
    distance: live(lap.totalDistance >= 0 ? lap.totalDistance : null), trackPos: live(L > 0 && lap.lapDistance >= 0 ? Math.min(100, (lap.lapDistance / L) * 100) : null),
    speed: live(t?.speed), gear: live(t?.gear), rpm: live(t?.engineRPM), throttle: live(t ? t.throttle * 100 : null), brake: live(t ? t.brake * 100 : null),
    // 온라인에서 상대가 텔레메트리를 막아 두면 배터리는 0으로 온다: 0%가 아니라 없음
    ers: live(st && !(restricted && st.ersStoreEnergy === 0) ? Math.min(100, (st.ersStoreEnergy / ERS_MAX_J) * 100) : null), ersMode: live(st?.ersDeployMode),
    aero: live(t2?.regulations2026 ? t2.activeAeroMode : t ? t.drs : null), overtakeMode: live(t2?.regulations2026 ? t2.overtakeActive : null),
    trapSpeed: live(trap?.speed),
  };
}
