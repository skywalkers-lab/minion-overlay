/** 경기 데이터 표의 열: 항목 표(DRIVER_FIELDS)에서 만든다. 값의 출처는 글자 색으로 보인다 */
import { DRIVER_FIELDS, formatField, type FieldGroup, type FieldKey } from '../../../race/fields.ts';
import type { Cell, ValueSource } from '../../../race/values.ts';
import type { Column } from '../base/grid.ts';
import { L, lang, nameOf } from '../base/i18n.ts';
import type { RaceRow } from './model.ts';

export const SOURCE_NAMES: Record<ValueSource, { ko: string; en: string }> = {
  live: { ko: '실시간·외부', en: 'Live or external' }, manual: { ko: '직접 입력', en: 'Typed in' }, imported: { ko: '가져온 값', en: 'Imported' },
  calculated: { ko: '계산한 값', en: 'Calculated' }, interpolated: { ko: '키프레임 사이 값', en: 'Between keyframes' }, unavailable: { ko: '데이터 없음', en: 'No data' },
};
export const GROUPS: Record<FieldGroup, { ko: string; en: string }> = {
  order: { ko: '순위', en: 'Order' }, timing: { ko: '기록', en: 'Timing' }, tyre: { ko: '타이어·피트', en: 'Tyres and pits' }, status: { ko: '상태·판정', en: 'Status and stewards' }, stats: { ko: '추월', en: 'Overtakes' }, telemetry: { ko: '텔레메트리', en: 'Telemetry' },
};
export const TYRE_COLORS: Record<string, string> = { S: '#e8002d', M: '#f5c518', H: '#f0f0ec', I: '#43b02a', W: '#0067ad' };

export interface ColumnExtras {
  /** 칸에 더할 표시 (키프레임 점 등) */
  mark?(r: RaceRow, k: FieldKey): { cls: string; title: string } | null;
  /** 드라이버·팀 칸 더블클릭 */
  openDriver?(r: RaceRow): void;
}

export function raceColumns(x: ColumnExtras = {}): Column<RaceRow>[] {
  const cols: Column<RaceRow>[] = [];
  for (const f of DRIVER_FIELDS) {
    const right = f.kind === 'gap' || f.kind === 'lapTime' || f.kind === 'num' || f.kind === 'int';
    cols.push({
      key: f.key, title: f.short, hint: nameOf(f), width: f.width, align: right ? 'r' : 'c', group: nameOf(GROUPS[f.group]), off: !f.shown, ...(f.key === 'position' ? { sticky: true, always: true } : {}),
      get: (r) => {
        const c = (r.cells as Partial<Record<FieldKey, Cell>>)[f.key], text = formatField(f, c?.v ?? null, lang), m = x.mark?.(r, f.key);
        const laps = f.key === 'gap' || f.key === 'interval' ? lapsText(r, f.key) : null;
        return {
          text: text || laps || '', cls: `src-${c?.v === null || !c ? (laps ? 'calculated' : 'unavailable') : c.s}${m ? ` ${m.cls}` : ''}`,
          title: `${nameOf(f)}: ${nameOf(SOURCE_NAMES[c && c.v !== null ? c.s : 'unavailable'])}${m ? `\n${m.title}` : ''}`,
          sort: c?.v ?? null, ...((f.key === 'tyre' || f.key === 'startTyre') && typeof c?.v === 'string' ? { color: TYRE_COLORS[c.v] ?? '#888' } : {}),
        };
      },
      raw: (r) => { const c = (r.cells as Partial<Record<FieldKey, Cell>>)[f.key]; return c?.v === null || !c ? '' : formatField(f, c.v, lang); },
      ...(f.kind === 'enum' ? { choices: () => [...(f.options ?? []).map((o) => ({ v: String(o.v), label: f.key === 'tyre' || f.key === 'startTyre' ? `${o.v}  ${nameOf(o)}` : nameOf(o), ...(TYRE_COLORS[String(o.v)] ? { color: TYRE_COLORS[String(o.v)]! } : {}) })), { v: '', label: L('비우기', 'Clear') }] } : {}),
      ...(f.kind === 'bool' ? { choices: () => [{ v: 'ON', label: 'ON' }, { v: 'OFF', label: 'OFF' }, { v: '', label: L('비우기', 'Clear') }] } : {}),
    });
    if (f.key === 'position') {
      cols.push({ key: 'driver', title: L('드라이버', 'Driver'), width: 150, sticky: true, always: true, readOnly: true, get: (r) => ({ text: `${r.p.firstName ? `${r.p.firstName.slice(0, 1)}. ` : ''}${r.p.lastName.toUpperCase()}`, title: r.p.fullName, color: r.team?.color ?? '#777', sort: r.p.lastName }), ...(x.openDriver ? { open: x.openDriver } : {}) },
        { key: 'number', title: L('번호', 'No.'), width: 44, align: 'r', readOnly: true, get: (r) => ({ text: r.p.number === null ? '' : String(r.p.number), sort: r.p.number }) },
        { key: 'code', title: L('약어', 'Code'), width: 48, align: 'c', off: true, readOnly: true, get: (r) => ({ text: r.p.code }) },
        { key: 'team', title: L('팀', 'Team'), width: 112, readOnly: true, get: (r) => ({ text: r.team?.name ?? '', title: r.team?.name ?? L('소속 팀 없음', 'No team') }) });
    }
  }
  return cols;
}

/** 랩다운이면 간격 대신 '1 LAP' */
function lapsText(r: RaceRow, k: 'gap' | 'interval'): string | null {
  const n = r.cells.lapsDown?.v;
  return k === 'gap' && typeof n === 'number' && n > 0 ? L(`${n}랩`, `${n} LAP${n > 1 ? 'S' : ''}`) : null;
}

/** 표 아래에 두는 색 설명 */
export const LEGEND: readonly ValueSource[] = ['manual', 'live', 'imported', 'calculated', 'interpolated'];
