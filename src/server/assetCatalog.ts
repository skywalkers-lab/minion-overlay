/**
 * 설정 창에서 바꿀 수 있는 에셋 칸 목록과 검증.
 * 칸(slot)은 에셋 폴더 안 상대 경로이고, 아래 규칙에 맞는 경로만 쓰기를 허락한다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { KNOWN_SURNAMES } from '../shared/drivers.ts';
import { TEAMS } from '../shared/teams.ts';
import { TRACK_ART_SLUGS } from '../shared/tracks.ts';

export interface AssetSlot {
  slot: string;
  label: string;
  hint?: string;
  kind: 'image' | 'font';
}

export interface AssetCategory {
  id: string;
  title: string;
  note: string;
  slots: AssetSlot[];
}

const BRAND: AssetSlot[] = [
  { slot: 'brand/logo.png', label: '방송 로고 (F1 로고)', hint: '타워 맨 위. 흰색·투명 배경 PNG', kind: 'image' },
  { slot: 'brand/channel-logo.png', label: '방송사 로고 (오른쪽 위)', hint: '올리면 기본 방송사 로고 대신 이 그림. 투명 배경 PNG, F1 TV 로고 자리(208×33)에 맞춤', kind: 'image' },
  { slot: 'brand/fia.png', label: 'FIA 로고', hint: '타워 머리, 페널티·레이스 컨트롤 배너, SC 띠', kind: 'image' },
  { slot: 'brand/timing-sponsor.png', label: '타이밍 스폰서 탭', hint: '랩 타이머·결과 카드 위 탭 (예: TAG Heuer)', kind: 'image' },
  { slot: 'brand/speed-sponsor.png', label: '스피드 스폰서 탭', hint: '속도 박스·속도 비교 카드 탭 (예: Aramco)', kind: 'image' },
  { slot: 'brand/fastest-icon.png', label: '패스티스트 랩 아이콘', hint: '타워 보라 칸의 스톱워치', kind: 'image' },
  { slot: 'brand/sc-sponsor.png', label: '세이프티카 스폰서', hint: "SC 동안 타워 LAP 줄 자리에 뜨는 로고 (예: AMG). 흰색·투명 배경 PNG, 190×17 칸에 맞춤", kind: 'image' },
  { slot: 'brand/sponsors/aws.png', label: '피트 창 아래 스폰서', hint: "PIT WINDOW 'powered by' 로고", kind: 'image' },
  { slot: 'brand/sponsors/pirelli.png', label: '폴 포지션 스폰서', hint: "드라이버 소개 자막 'PIRELLI POLE POSITION' 줄 로고", kind: 'image' },
  { slot: 'design/halo-1.png', label: '헤일로 디자인 그림 1', hint: "Halo Design 1.png (1920×1080). 없으면 앱에 내장된 기본 디자인을 씁니다", kind: 'image' },
  { slot: 'design/halo-2.png', label: '헤일로 디자인 그림 2', hint: "Halo Design 2.png. 없으면 내장 기본 디자인의 아래 호(halo2)를 씁니다", kind: 'image' },
];

const FONTS: AssetSlot[] = [
  ['display-regular', 'Display Regular (본문)'], ['display-bold', 'Display Bold (이름·제목)'], ['display-black', 'Display Black (SC 띠 등)'],
  ['display-wide', 'Display Wide'], ['position-light', '순위 숫자 Light'], ['position-regular', '순위 숫자 Regular'], ['position-bold', '순위 숫자 Bold'],
  ['number-medium', '차 번호 Medium'], ['number-semibold', '차 번호 SemiBold'], ['number-bold', '차 번호 Bold'],
  ['number-semibold-italic', '차 번호 SemiBold Italic'], ['number-bold-italic', '차 번호 Bold Italic'],
].map(([k, l]) => ({ slot: `fonts/${k}`, label: l!, hint: '.otf 또는 .ttf', kind: 'font' as const }));

export const FONT_KEYS = new Set(FONTS.map((f) => f.slot.slice('fonts/'.length)));

export function catalog(assetsDir: string): AssetCategory[] {
  const teams = [...new Set(Object.values(TEAMS).map((t) => t.key))].map((k) => ({ slot: `teams/${k}.png`, label: TEAMS[k]!.name, kind: 'image' as const }));
  // 아는 드라이버 + 폴더에 이미 있는 다른 사진
  const known = new Set(KNOWN_SURNAMES);
  let extra: string[] = [];
  try { extra = fs.readdirSync(path.join(assetsDir, 'drivers')).filter((f) => /^[A-Z]{2,24}\.png$/.test(f)).map((f) => f.slice(0, -4)).filter((n) => !known.has(n)); } catch { /* 폴더 없음 */ }
  const drivers = [...KNOWN_SURNAMES, ...extra.sort()].map((n) => ({ slot: `drivers/${n}.png`, label: n, kind: 'image' as const }));
  let sponsors: AssetSlot[] = [];
  try { sponsors = fs.readdirSync(path.join(assetsDir, 'brand/sponsors')).filter((f) => /^[a-z0-9-]{1,32}\.png$/.test(f) && f !== 'aws.png' && f !== 'pirelli.png').map((f) => ({ slot: `brand/sponsors/${f}`, label: f.slice(0, -4), kind: 'image' as const })); } catch { /* 없음 */ }
  return [
    { id: 'brand', title: '브랜드 로고', note: 'PNG를 올리면 바로 오버레이에 반영됩니다. 되돌리면 기본 그림(또는 글자 로고)으로 돌아갑니다.', slots: [...BRAND, ...sponsors] },
    { id: 'teams', title: '팀 로고', note: '타워, 배틀 카드, 랩 타이머 등 팀 로고가 들어가는 모든 곳에 쓰입니다. 없으면 팀 색 막대로 대신합니다.', slots: teams },
    { id: 'drivers', title: '드라이버 사진', note: '파일 이름은 성(대문자)으로 저장됩니다. 상반신이 보이는 투명 배경 PNG가 가장 잘 맞습니다. 새 드라이버는 아래 칸에 성을 적고 올리세요.', slots: drivers },
    { id: 'tracker', title: '트래커 배경', note: '/tracker/ 전체 화면 페이지의 서킷 배경 그림 (2560×1440 또는 1920×1080 PNG). 폴더에서 가져오기로 Backgrounds 폴더를 고르면 이름대로 한 번에 들어갑니다. 지도 맞춤은 /tracker/?calibrate=1 에서.', slots: TRACK_ART_SLUGS.map((k) => ({ slot: `tracker/${k}.png`, label: k.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' '), kind: 'image' as const })) },
    { id: 'fonts', title: '글꼴', note: '공식 서체 파일을 올리면 해당 굵기에 바로 쓰입니다. 없으면 무료 Titillium Web으로 대신합니다.', slots: FONTS },
  ];
}

/** 쓰기를 허락하는 칸인지. 글꼴은 확장자 없이 'fonts/<key>' 로 받는다 */
export function validSlot(slot: string): boolean {
  if (/^brand\/(logo|channel-logo|fia|timing-sponsor|speed-sponsor|fastest-icon)\.png$/.test(slot)) return true;
  if (/^brand\/sponsors\/[a-z0-9-]{1,32}\.png$/.test(slot)) return true;
  if (/^teams\/[a-z]{2,16}\.png$/.test(slot)) return Object.values(TEAMS).some((t) => slot === `teams/${t.key}.png`);
  if (/^drivers\/[A-Z]{2,24}\.png$/.test(slot)) return true;
  if (/^flags\/[a-z]{2}\.png$/.test(slot)) return true;
  if (/^design\/halo-[12]\.png$/.test(slot)) return true;
  if (/^tracker\/[a-z-]{2,24}\.png$/.test(slot)) return (TRACK_ART_SLUGS as readonly string[]).includes(slot.slice(8, -4));
  if (/^fonts\/[a-z-]+$/.test(slot)) return FONT_KEYS.has(slot.slice('fonts/'.length));
  return false;
}

/** 파일 내용이 그 칸에 맞는 형식인지 (PNG, OTF/TTF). 맞으면 저장할 확장자 */
export function sniff(slot: string, buf: Buffer): '.png' | '.otf' | '.ttf' | null {
  if (slot.startsWith('fonts/')) {
    const tag = buf.subarray(0, 4).toString('latin1');
    if (tag === 'OTTO') return '.otf';
    if (buf.readUInt32BE(0) === 0x00010000 || tag === 'true') return '.ttf';
    return null;
  }
  const png = buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a;
  return png ? '.png' : null;
}

/** 칸의 실제 파일 경로 (글꼴은 있는 확장자로). 없으면 null */
export function existingFile(assetsDir: string, slot: string): string | null {
  const cands = slot.startsWith('fonts/') ? [`${slot}.otf`, `${slot}.ttf`] : [slot];
  for (const c of cands) { const p = path.join(assetsDir, c); if (fs.existsSync(p)) return c; }
  return null;
}
