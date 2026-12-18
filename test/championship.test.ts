import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChampionshipDirector, liveStandings, parseStandingsCsv, sanitizeChampionship } from '../src/logic/championship.ts';
import { encodeLapData, encodeParticipants, encodeSession } from '../src/mock/encode.ts';
import { ResultStatus } from '../src/parser/constants.ts';
import { feed, newState } from './helpers.ts';

function race() {
  const s = newState();
  return feed(s, encodeSession({ totalLaps: 58, trackLength: 5281, sessionType: 15, trackId: 14, safetyCarStatus: 0, sessionTime: 1164 }),
    encodeParticipants([
      { name: 'Kimi ANTONELLI', teamId: 476, raceNumber: 12 }, { name: 'Max VERSTAPPEN', teamId: 478, raceNumber: 1 },
      { name: 'George RUSSELL', teamId: 476, raceNumber: 63 }, { name: 'Lewis HAMILTON', teamId: 477, raceNumber: 44 },
    ], { sessionTime: 1164 }),
    encodeLapData([1, 2, 4, 6].map((p) => ({ carPosition: p, currentLapNum: 8, totalDistance: 40000 - p * 50, resultStatus: ResultStatus.Active })), { sessionTime: 1164 }));
}
const SET = sanitizeChampionship({ finalRound: true, standings: [{ name: 'ANTONELLI', points: 427 }, { name: 'Max Verstappen', points: 316 }, { name: 'RUSSELL', points: 282 }, { name: 'HAMILTON', points: 275 }, { name: 'NORRIS', points: 200 }] });

test('리그 순위: 지금 순위 점수를 더해 다시 정렬 (아부다비 1164s 화면 값)', () => {
  const rows = liveStandings(race(), SET);
  assert.deepEqual(rows.slice(0, 4).map((r) => [r.name, r.base + r.gain]), [['ANTONELLI', 452], ['VERSTAPPEN', 334], ['RUSSELL', 294], ['HAMILTON', 283]]);
  assert.equal(rows[4]!.carIndex, null); // 이번 레이스에 없는 드라이버도 순위에 남는다
});

test('리그 순위 카드: 비추는 드라이버가 든 4줄 + 문장', () => {
  const d = new ChampionshipDirector();
  d.trigger(true);
  const vm = d.build(race(), SET, 2, false)!;
  assert.deepEqual(vm.rows.map((r) => `${r.position} ${r.lastName} ${r.gain} ${r.total}${r.focus ? ' *' : ''}`), ['1 ANTONELLI +25 452', '2 VERSTAPPEN +18 334', '3 RUSSELL +12 294 *', '4 HAMILTON +8 283']);
  assert.equal(vm.sentence, 'RUSSELL WILL FINISH 3rd IN THE CHAMPIONSHIP');
  assert.equal(vm.focus.number, 63);
});

test('리그 순위 CSV', () => {
  const r = parseStandingsCsv('Pos,Driver,Points\n1,"Lando NORRIS",408\n2;Oscar PIASTRI;392\n');
  assert.deepEqual(r.standings, [{ name: 'Lando NORRIS', points: 408 }, { name: 'Oscar PIASTRI', points: 392 }]);
});
