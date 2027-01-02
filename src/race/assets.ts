/**
 * 로스터의 로고·사진을 방송 렌더러가 찾을 수 있게 하는 표.
 *
 * 렌더러는 팀 키와 드라이버 이름으로 그림을 찾는다. 실시간 모드에는 이 표가 없어서 예전처럼 /assets/ 폴더를 본다.
 * 표가 있으면 표에 있는 것만 쓴다: 로스터에 사진이 없는 드라이버에게 이름이 같은 실제 선수의 사진이 나오지 않게 null(그림 없음)을 적는다.
 */
import { NO_TEAM_KEY } from './legacy.ts';
import type { OverlayBuilder } from './vm.ts';
import { isAssetRef } from './roster.ts';

export interface AssetMap {
  /** 팀 키 → 로고 주소 (null = 로고 없음, 팀 색 칩) */
  teams: Record<string, string | null>;
  /** 사진 열쇠(photoName) → 사진 주소 */
  drivers: Record<string, string | null>;
  /** 표에 없는 팀·드라이버는 예전처럼 /assets/ 에서 찾는다 (실시간에서 로스터를 일부만 연결했을 때) */
  partial?: boolean;
}

/** 가져온 그림이 나가는 주소 */
export const ASSET_ROUTE = '/studio/assets/';

/** 그림 참조 → 주소. 형식이 틀리면 null */
export function assetUrl(ref: string | null | undefined): string | null {
  if (!ref || !isAssetRef(ref)) return null;
  const i = ref.indexOf(':'), kind = ref.slice(0, i), name = encodeURIComponent(ref.slice(i + 1));
  switch (kind) {
    case 'asset': return `${ASSET_ROUTE}${name}`;
    case 'team': return `/assets/teams/${name}.png`;
    case 'driver': return `/assets/drivers/${name}.png`;
    case 'flag': return `/assets/flags/${name.toLowerCase()}.png`;
    default: return null;
  }
}

/** 로스터를 쓰는 쪽(OverlayBuilder)이 주는 이름표 */
type Keys = Pick<OverlayBuilder, 'snapshot' | 'participants' | 'teamKeys' | 'photoKey' | 'lastNameOf'>;

export function assetMapOf(b: Keys): AssetMap {
  const out: AssetMap = { teams: { [NO_TEAM_KEY]: null }, drivers: {} };
  const keys = b.teamKeys();
  for (const t of b.snapshot.teams) { const k = keys.get(t.id); if (k) out.teams[k] = assetUrl(t.logo); }
  for (const p of b.participants) out.drivers[b.photoKey(p.entryId)] = assetUrl(p.photo);
  return out;
}

/** 실시간 + 로스터 연결: 로직은 성(姓)으로만 사진을 찾으므로, 성이 겹치면 남의 사진이 나오지 않게 비운다 */
export function liveAssetMapOf(b: Keys): AssetMap {
  const out = assetMapOf(b);
  out.partial = true;
  out.drivers = {};
  for (const p of b.participants) { const k = b.lastNameOf(p.entryId); out.drivers[k] = k in out.drivers ? null : assetUrl(p.photo); }
  return out;
}

/** 이 프로젝트·로스터가 쓰는 그림 주소 전부 (미리 읽어 둘 것) */
export function assetUrls(m: AssetMap, extra: readonly (string | null)[] = []): string[] {
  return [...new Set([...Object.values(m.teams), ...Object.values(m.drivers), ...extra].filter((u): u is string => u !== null))];
}
