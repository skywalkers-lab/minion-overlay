import { parsePacket } from '../src/parser/packets.ts';
import { applyPacket, createRaceState, type RaceState } from '../src/state/raceState.ts';

export function feed(state: RaceState, ...bufs: Buffer[]): RaceState {
  for (const b of bufs) {
    const p = parsePacket(b);
    if (p) applyPacket(state, p);
  }
  return state;
}

export function newState(): RaceState {
  return createRaceState();
}
