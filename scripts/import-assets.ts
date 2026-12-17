/**
 * 개인용 에셋(공식 서체, 팀 로고, 방송 로고)을 assets/local/ 로 모은다. 저장소에는 올리지 않는다.
 *
 *   npm run assets -- "H:\\F1_font_and_logos"        (여러 폴더를 줄 수도 있다)
 *
 * 지정한 폴더를 재귀로 훑어서 아래 이름으로 복사한다. 같은 대상이 여러 개면 연도가 높은 파일, 흰색 버전을 우선한다.
 *   fonts/display-regular|bold|wide|black.(otf|ttf), fonts/position-light|regular|bold.(otf|ttf) (KH Interference, 순위 숫자)
 *   fonts/number-medium|semibold|bold(-italic).ttf (Chakra Petch, 드라이버 번호)
 *   teams/<teamKey>.png      (mercedes, ferrari, redbull, williams, aston, alpine, rb, haas, mclaren, audi, cadillac, sauber)
 *   brand/logo.png, brand/fia.png, brand/timing-sponsor.png (방송 로고, FIA 로고, 랩 타이머 스폰서 탭)
 *   brand/speed-sponsor.png  (Aramco 로고, 스피드 박스 위 파란 탭)
 *   brand/fastest-icon.png   (Fastest Lap Icon.png, 타워 패스티스트 랩 배지의 스톱워치)
 *   brand/sponsors/<이름>.png (sponsor(s)/sponser 폴더의 다른 스폰서 로고, 예: dhl, pirelli, rolex)
 *   drivers/<성>.png         (Photos 폴더의 드라이버 헤드샷, 예: Photos/George Russell.png)
 *   flags/<국가 코드>.png    (Flags 폴더의 국기, 예: Flags/España.png → flags/es.png. 세션 정보 띠)
 *   design/halo-1.png, halo-2.png (Design/Halo Design 1.png, 2.png: 사용자 헤일로 디자인 그림. 렌더러가 배경판·조각을 뽑아 쓴다)
 *   bg/background.mp4        (Renders/Background_Animation.mp4, 그래픽 공용 움직이는 배경. 없으면 렌더러가 실측값으로 직접 그린다)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ASSETS_DIR } from '../src/server/server.ts';
import { KNOWN_SURNAMES } from '../src/shared/drivers.ts';
import { flagCodeOf, trackArtSlug } from '../src/shared/tracks.ts';

export interface AssetMatch { target: string; score: number }

const FONT_RULES: [RegExp, string][] = [
  [/^formula1[-_ ]?display[-_ ]?regular\.(otf|ttf)$/i, 'display-regular'],
  [/^formula1[-_ ]?display[-_ ]?bold\.(otf|ttf)$/i, 'display-bold'],
  [/^formula1[-_ ]?display[-_ ]?wide\.(otf|ttf)$/i, 'display-wide'],
  [/^formula1[-_ ]?display[-_ ]?black\.(otf|ttf)$/i, 'display-black'],
  // 드라이버 번호 서체 (Chakra Petch)
  [/^chakra[-_ ]?petch[-_ ]?semibold\.(otf|ttf)$/i, 'number-semibold'],
  [/^chakra[-_ ]?petch[-_ ]?bold\.(otf|ttf)$/i, 'number-bold'],
  [/^chakra[-_ ]?petch[-_ ]?bold[-_ ]?italic\.(otf|ttf)$/i, 'number-bold-italic'],
  [/^chakra[-_ ]?petch[-_ ]?semibold[-_ ]?italic\.(otf|ttf)$/i, 'number-semibold-italic'],
  [/^chakra[-_ ]?petch[-_ ]?medium\.(otf|ttf)$/i, 'number-medium'],
  // 순위표 순위 숫자 서체 (실제 방송 버전)
  [/^kh[-_ ]?interference(trial)?[-_ ]?light\.(otf|ttf)$/i, 'position-light'],
  [/^kh[-_ ]?interference(trial)?[-_ ]?regular\.(otf|ttf)$/i, 'position-regular'],
  [/^kh[-_ ]?interference(trial)?[-_ ]?bold\.(otf|ttf)$/i, 'position-bold'],
];

// 순서 중요: racingbulls 를 redbull 보다 먼저 본다
const TEAM_RULES: [RegExp, string][] = [
  [/racing ?bulls|visa ?cash ?app|alpha ?tauri|^rb\.png$/i, 'rb'],
  [/red ?bull/i, 'redbull'],
  [/mercedes/i, 'mercedes'],
  [/ferrari/i, 'ferrari'],
  [/williams/i, 'williams'],
  [/aston ?martin/i, 'aston'],
  [/alpine/i, 'alpine'],
  [/haas/i, 'haas'],
  [/mclaren/i, 'mclaren'],
  [/audi/i, 'audi'],
  [/cadillac/i, 'cadillac'],
  [/sauber|kick/i, 'sauber'],
];

/** 파일 이름 하나를 대상 경로로 분류한다. 해당 없으면 null */
export function classifyAsset(file: string): AssetMatch | null {
  const base = path.basename(file);
  const ext = path.extname(base).toLowerCase();
  for (const [re, name] of FONT_RULES) if (re.test(base)) return { target: `fonts/${name}${ext}`, score: 0 };
  if (/^background[ _-]?animation\.mp4$/i.test(base)) return { target: 'bg/background.mp4', score: 0 };
  if (ext !== '.png') return null;
  { const m = base.match(/^halo[ _-]?design[ _-]?([12])\.png$/i); if (m) return { target: `design/halo-${m[1]}.png`, score: 0 }; }
  if (/^f1[ _-]?logo\.png$/i.test(base)) return { target: 'brand/logo.png', score: 0 };
  if (/^fia[ _-]?logo\.png$/i.test(base)) return { target: 'brand/fia.png', score: 0 };
  if (/^tag[ _-]?heuer[ _-]?logo\.png$/i.test(base)) return { target: 'brand/timing-sponsor.png', score: 0 };
  if (/^fastest[ _-]?lap[ _-]?icon\.png$/i.test(base)) return { target: 'brand/fastest-icon.png', score: 0 };
  if (/^aramco/i.test(base)) return { target: 'brand/speed-sponsor.png', score: 0 };
  {
    const folder = path.dirname(file).split(/[\\/]/).at(-1) ?? '';
    if (/^spons[oe]rs?$/i.test(folder)) {
      const slug = base.replace(/\.png$/i, '').split(/[ _.-]/)[0]!.toLowerCase().replace(/[^a-z0-9]/g, '');
      return slug ? { target: `brand/sponsors/${slug}.png`, score: 0 } : null;
    }
  }
  // 드라이버 헤드샷: Photos 폴더의 "<성>.png" (예: Photos/George Russell.png) → drivers/RUSSELL.png
  const parent = path.dirname(file).split(/[\\/]/).at(-1) ?? '';
  if (/^(photos?|drivers?|headshots?)$/i.test(parent)) {
    const plain = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const hit = KNOWN_SURNAMES.find((s) => new RegExp(`\\b${s}\\b`).test(plain));
    if (hit) return { target: `drivers/${hit}.png`, score: 0 };
  }
  // 트래커 배경 (사용자 자기 그림): 'Tracker/Backgrounds/Las Vegas.png' → tracker/las-vegas.png
  if (/^backgrounds?$/i.test(parent)) {
    const slug = trackArtSlug(base);
    return slug ? { target: `tracker/${slug}.png`, score: 0 } : null;
  }
  if (/^flags?$/i.test(parent)) {
    const code = flagCodeOf(base);
    return code ? { target: `flags/${code}.png`, score: 0 } : null;
  }
  // "Team Logos/Red Bull.png" 처럼 팀 로고 폴더에 정리해 둔 파일은 이름에 logo가 없어도 받고, 가장 우선한다
  const dirs = path.dirname(file).split(/[\\/]/);
  const inTeamFolder = /^team ?logos?$/i.test(dirs.at(-1) ?? '');
  if (dirs.some((d) => /^f[234]$/i.test(d))) return null; // 하위 카테고리(F2 등) 로고는 제외
  if (!inTeamFolder && !/logo/i.test(base)) return null;
  const year = Number(base.match(/20\d\d/)?.[0] ?? 0);
  const score = (inTeamFolder ? 1_000_000 : 0) + year * 10 + (/white/i.test(base) ? 1 : 0);
  for (const [re, key] of TEAM_RULES) if (re.test(base)) return { target: `teams/${key}.png`, score };
  return null;
}

function* walk(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}

/** 폴더들을 훑어 에셋 폴더로 복사한다 (설정 창 '폴더에서 가져오기'도 이것을 쓴다) */
export function importAssets(sources: string[], out: string): { target: string; file: string }[] {
  const best = new Map<string, { file: string; score: number }>();
  for (const src of sources) {
    for (const file of walk(path.resolve(src))) {
      const m = classifyAsset(file);
      if (!m) continue;
      const cur = best.get(m.target);
      if (!cur || m.score > cur.score) best.set(m.target, { file, score: m.score });
    }
  }
  const done: { target: string; file: string }[] = [];
  for (const [target, { file }] of [...best].sort()) {
    const dest = path.join(out, target);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(file, dest);
    done.push({ target, file });
  }
  return done;
}

function main(): void {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const out = outIdx >= 0 ? path.resolve(args[outIdx + 1]!) : DEFAULT_ASSETS_DIR;
  const sources = outIdx >= 0 ? args.filter((_, i) => i !== outIdx && i !== outIdx + 1) : args;
  if (sources.length === 0) {
    console.error('usage: npm run assets -- <folder> [<folder> ...] [--out assets/local]');
    process.exit(1);
  }
  const done = importAssets(sources, out);
  for (const { target, file } of done) console.log(`${target}  ←  ${file}`);
  console.log(`[assets] ${done.length}개 → ${out}`);
}

// 직접 실행했을 때만 (서버 묶음 안에 들어가도 돌지 않게 파일 이름도 본다)
if (process.argv[1] && /import-assets\.ts$/.test(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
