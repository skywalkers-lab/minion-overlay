/**
 * 사용자 설정 (설정 창에서 바꾼다). 에셋 폴더의 settings.json 에 저장되고, 바뀌면 바로 엔진·렌더러에 반영된다.
 * 에셋 폴더는 .gitignore 되어 있어 저장소에는 올라가지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { STEWARDS } from './logic/raceGraphics.ts';
import { SC_PIT_LOSS_OPTS } from './logic/scPitLoss.ts';
import { TEAMS } from './shared/teams.ts';

export interface OverlaySettings {
  /** 타워 머리 글자 */
  text: {
    /** F1 로고 옆 두 줄 (기본 'FIA Formula 1' / 'World Championship') */
    fiaLine1: string;
    fiaLine2: string;
    /** ™ 표시 */
    trademark: boolean;
    /** 방송 로고 그림이 없을 때 쓰는 글자 로고 */
    wordmark: string;
    wordmarkSub: string;
  };
  graphics: {
    /** 페널티 연출: 조사 중 → 결과 */
    stewards: boolean;
    verdictSec: number;
    collisionWindowSec: number;
    /** 세이프티카 중 'PIT STOPS +12s' 박스 */
    scPitLoss: boolean;
  };
  /** 팀 색 덮어쓰기 (teamKey → #RRGGBB). 비우면 기본 색 */
  teamColors: Record<string, string>;
}

export const DEFAULT_SETTINGS: OverlaySettings = {
  text: { fiaLine1: 'FIA Formula 1', fiaLine2: 'World Championship', trademark: true, wordmark: 'MINION', wordmarkSub: 'RACE OVERLAY' },
  graphics: { stewards: true, verdictSec: 20, collisionWindowSec: 10, scPitLoss: true },
  teamColors: {},
};

const DEFAULT_TEAM_COLORS: Record<string, string> = Object.fromEntries(Object.values(TEAMS).map((t) => [t.key, t.color]));

const str = (v: unknown, def: string, max = 40) => (typeof v === 'string' ? v.slice(0, max) : def);
const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
const num = (v: unknown, def: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);

/** 아무 JSON이나 받아 형식에 맞는 설정으로 고친다 (모르는 값은 버리고, 빠진 값은 기본값) */
export function sanitizeSettings(raw: unknown): OverlaySettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, any>;
  const t = (r.text ?? {}) as Record<string, unknown>;
  const g = (r.graphics ?? {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const teamColors: Record<string, string> = {};
  if (typeof r.teamColors === 'object' && r.teamColors !== null) {
    for (const [k, v] of Object.entries(r.teamColors as Record<string, unknown>)) {
      if (k in DEFAULT_TEAM_COLORS && typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) teamColors[k] = v.toUpperCase();
    }
  }
  return {
    text: {
      fiaLine1: str(t.fiaLine1, d.text.fiaLine1),
      fiaLine2: str(t.fiaLine2, d.text.fiaLine2),
      trademark: bool(t.trademark, d.text.trademark),
      wordmark: str(t.wordmark, d.text.wordmark, 16),
      wordmarkSub: str(t.wordmarkSub, d.text.wordmarkSub, 24),
    },
    graphics: {
      stewards: bool(g.stewards, d.graphics.stewards),
      verdictSec: num(g.verdictSec, d.graphics.verdictSec, 3, 120),
      collisionWindowSec: num(g.collisionWindowSec, d.graphics.collisionWindowSec, 1, 60),
      scPitLoss: bool(g.scPitLoss, d.graphics.scPitLoss),
    },
    teamColors,
  };
}

export function settingsFile(assetsDir: string): string {
  return path.join(assetsDir, 'settings.json');
}

export function loadSettings(assetsDir: string): OverlaySettings {
  try {
    return sanitizeSettings(JSON.parse(fs.readFileSync(settingsFile(assetsDir), 'utf8')));
  } catch {
    return sanitizeSettings({});
  }
}

export function saveSettings(assetsDir: string, s: OverlaySettings): void {
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(settingsFile(assetsDir), JSON.stringify(s, null, 2));
}

/** 엔진 쪽 값에 반영한다 (렌더러 쪽 글자는 서버가 'settings' 메시지로 보낸다) */
export function applySettings(s: OverlaySettings): void {
  STEWARDS.enabled = s.graphics.stewards;
  STEWARDS.verdictMs = s.graphics.verdictSec * 1000;
  STEWARDS.collisionPenaltyWindowMs = s.graphics.collisionWindowSec * 1000;
  SC_PIT_LOSS_OPTS.enabled = s.graphics.scPitLoss;
  for (const [key, def] of Object.entries(DEFAULT_TEAM_COLORS)) {
    const t = TEAMS[key];
    if (t) t.color = s.teamColors[key] ?? def;
  }
}

export function defaultTeamColors(): Record<string, string> {
  return { ...DEFAULT_TEAM_COLORS };
}
