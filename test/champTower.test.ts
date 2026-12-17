import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChampTowerDirector, constructorTable } from '../src/logic/championTower.ts';
import { sanitizeChampionship } from '../src/logic/championship.ts';
import { encodeLapData, encodeParticipants, encodeSession } from '../src/mock/encode.ts';
import { ResultStatus, SafetyCarStatus } from '../src/parser/constants.ts';
import { feed, newState } from './helpers.ts';

const SET = sanitizeChampionship({ standings: [{ name: 'RUSSELL', points: 250 }, { name: 'ANTONELLI', points: 380 }, { name: 'HAMILTON', points: 259, team: 'ferrari' }] });

function at(t: number, sc: number) {
  return [encodeSession({ totalLaps: 50, trackLength: 5000, sessionType: 15, trackId: 31, safetyCarStatus: sc, sessionTime: t }),
    encodeParticipants([{ name: 'George RUSSELL', teamId: 476, raceNumber: 63 }, { name: 'Kimi ANTONELLI', teamId: 476, raceNumber: 12 }], { sessionTime: t }),
    encodeLapData([{ carPosition: 1, currentLapNum: 1, resultStatus: ResultStatus.Active }, { carPosition: 2, currentLapNum: 1, resultStatus: ResultStatus.Active }], { sessionTime: t })];
}

test('챔피언십 표: 포메이션 랩 8초 뒤 드라이버 → (빈 7.6초) → 컨스트럭터, 출발하면 바로 거둠', () => {
  const s = newState(); const d = new ChampTowerDirector();
  feed(s, ...at(100, SafetyCarStatus.FormationLap)); assert.equal(d.build(s, SET), null);
  feed(s, ...at(109, SafetyCarStatus.FormationLap));
  const v = d.build(s, SET)!;
  assert.equal(v.kind, 'drivers');
  assert.deepEqual(v.rows.map((r) => `${r.position} ${r.name} ${r.teamKey} ${r.points}`), ['1 ANTONELLI mercedes 380', '2 HAMILTON ferrari 259', '3 RUSSELL mercedes 250']);
  // 두 표 사이 7.6초는 순위표가 빈다 (상파울루 P2 실측)
  feed(s, ...at(109 + 12.5, SafetyCarStatus.FormationLap));
  assert.equal(d.build(s, SET)!.kind, 'gap');
  feed(s, ...at(109 + 12 + 7.6 + 0.5, SafetyCarStatus.FormationLap));
  assert.equal(d.build(s, SET)!.kind, 'constructors');
  feed(s, ...at(133, SafetyCarStatus.None));
  assert.equal(d.build(s, SET), null);
  // 같은 세션에서 포메이션 랩은 한 번만
  feed(s, ...at(135, SafetyCarStatus.FormationLap)); feed(s, ...at(145, SafetyCarStatus.FormationLap));
  assert.equal(d.build(s, SET), null);
});

test('챔피언십 표: 세이프티카 20초 뒤 한 번, 다음 세이프티카에 또', () => {
  const s = newState(); const d = new ChampTowerDirector();
  feed(s, ...at(500, SafetyCarStatus.Full)); d.build(s, SET);
  feed(s, ...at(521, SafetyCarStatus.Full)); assert.equal(d.build(s, SET)!.kind, 'drivers');
  feed(s, ...at(560, SafetyCarStatus.Full)); assert.equal(d.build(s, SET), null);
  feed(s, ...at(600, SafetyCarStatus.None)); d.build(s, SET);
  feed(s, ...at(700, SafetyCarStatus.Virtual)); d.build(s, SET);
  feed(s, ...at(721, SafetyCarStatus.Virtual)); assert.equal(d.build(s, SET)!.kind, 'drivers');
});

test('컨스트럭터 표: 팀 표가 없으면 드라이버 점수를 팀별로 합친다', () => {
  const s = newState(); feed(s, ...at(100, SafetyCarStatus.None));
  assert.deepEqual(constructorTable(s, SET).map((r) => `${r.name} ${r.points}`), ['MERCEDES 630', 'FERRARI 259']);
});
