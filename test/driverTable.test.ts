import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDriverCsv, setDriverTable, mapParticipant, sanitizeDrivers } from '../src/logic/driverTable.ts';
import { driverCode, displaySurname } from '../src/logic/format.ts';
import { buildTower, defaultTowerControls } from '../src/logic/tower.ts';
import { encodeLapData, encodeParticipants, encodeSession } from '../src/mock/encode.ts';
import { ResultStatus } from '../src/parser/constants.ts';
import { feed, newState } from './helpers.ts';

test('CSV: 머리글 이름으로 열 찾기, 따옴표, 세미콜론', () => {
  const r = parseDriverCsv('\uFEFFNumber;Gamertag;Display Name;Abbr\n33;"xX_Max_Xx";Max Verstappen;ver\n;"Some, One";;\n');
  assert.deepEqual(r.entries, [
    { match: 'xX_Max_Xx', name: 'Max Verstappen', code: 'VER', number: 33 },
    { match: 'Some, One', name: '', code: '', number: null },
  ]);
  const plain = parseDriverCsv('#4,Lando NORRIS,NOR,1');
  assert.deepEqual(plain.entries, [{ match: '#4', name: 'Lando NORRIS', code: 'NOR', number: 1 }]);
});

test('표: 게임 이름·번호로 맞춰 이름·번호·약자를 바꾼다', () => {
  setDriverTable(sanitizeDrivers([{ match: 'xx_max_XX', name: 'Max VERSTAPPEN', code: 'MVX', number: 1 }, { match: '#23', name: 'Alex ALBON', code: '', number: null }]));
  try {
    const s = newState();
    feed(s, encodeSession({ totalLaps: 10, trackLength: 5000, sessionType: 15, trackId: 31, safetyCarStatus: 0 }),
      encodeParticipants([{ name: 'XX_Max_Xx', teamId: 478, raceNumber: 33 }, { name: 'Player', teamId: 479, raceNumber: 23 }]),
      encodeLapData([
        { carPosition: 1, currentLapNum: 2, totalDistance: 6000, resultStatus: ResultStatus.Active },
        { carPosition: 2, currentLapNum: 2, deltaToCarInFrontInMS: 900, totalDistance: 5900, resultStatus: ResultStatus.Active },
      ]));
    assert.equal(s.cars[0]!.participant!.raceNumber, 1);
    assert.equal(displaySurname(s.cars[0]!.participant!.name), 'VERSTAPPEN');
    assert.deepEqual(buildTower(s, defaultTowerControls).rows.map((r) => r.code), ['MVX', 'ALB']);
    assert.equal(mapParticipant({ ...s.cars[1]!.participant!, name: 'Nobody', raceNumber: 7 }).name, 'Nobody');
  } finally { setDriverTable([]); }
  assert.equal(driverCode('Max VERSTAPPEN'), 'VER');
});
