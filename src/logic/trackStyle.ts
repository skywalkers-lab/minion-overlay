/**
 * 트랙맵·헤일로 코너·마샬 구간 표시 설정 (디자인 토큰). 2026-12-16 'Track Map & Halo Graphics Enhancement'.
 * 전역 기본값(settings.options.trackStyle)과 서킷별 덮어쓰기(circuits/<trackId>.json의 user.style)를 나눈다:
 * 서킷 값은 사용자가 지정한 항목만 있고, 나머지는 전역 값을 물려받는다 (effectiveStyle).
 * 렌더러는 이 값을 CSS 변수·클래스로만 쓴다 (화면에 숫자를 박아 넣지 않음).
 */

export type TrackMapMode = 'auto' | 'broadcast' | 'qualifying' | 'battle' | 'circuitGuide' | 'raceControl' | 'pitStrategy' | 'minimal';
export const TRACK_MAP_MODES: TrackMapMode[] = ['auto', 'broadcast', 'qualifying', 'battle', 'circuitGuide', 'raceControl', 'pitStrategy', 'minimal'];

export interface TrackStyle {
  mode: TrackMapMode;
  /** 지도 회전 (도, 시계 방향). 표시 단계에서만 적용 — 코너 방향·거리·판정과 무관 */
  rotation: number;
  /** 좌우 뒤집기 (표시만). 실제 주행 방향 반대(역방향 레이아웃)와는 다르다 */
  mirror: boolean;
  /** 트랙 선 전체 폭 (화면 px). 2026 아부다비 실측: 흰 4 + 어두운 가운데 2~3 + 흰 4 ≈ 11 */
  lineWidth: number;
  /** double = 중계 지도처럼 두 줄 도로 (흰 테두리 + 어두운 가운데) / single = 한 줄 */
  lineStyle: 'double' | 'single';
  lineColor: string;
  lineOpacity: number;
  showPit: boolean;
  pitColor: string;
  markerSize: number;
  /** 이름표: all = 모두(겹치면 숨김) / priority = 비추는 차·선두·배틀만 / focus = 비추는 차만 / none */
  labels: 'all' | 'priority' | 'focus' | 'none';
  labelSize: number;
  /** 비추는 차 강조: ring = 흰 테두리 + 크게 / glow = 제한된 빛 / grow = 크게만 */
  highlight: 'ring' | 'glow' | 'grow';
  showCorners: boolean;
  /** 트랙맵 코너 번호 옆에 코너 이름 (이름이 여러 코너를 덮으면 처음 코너에 한 번) */
  showCornerNames: boolean;
  /** 코너 이름 언어 (트랙맵·헤일로): en = 원어 / ko = 한국어 음역 */
  cornerNameLang: 'en' | 'ko';
  /** 곡률로 찾은 자동 후보 번호도 지도에 (꺼 두면 사용자가 확정한 코너만. 서킷 가이드 모드는 늘 표시) */
  showAutoCorners: boolean;
  cornerSize: number;
  showSectors: boolean;
  showDrs: boolean;
  showDirection: boolean;
  /** 이름표 겹침: avoid = 자리 옮기고 안 되면 숨김 / hide = 겹치면 숨김 / off = 그대로 */
  labelCollision: 'avoid' | 'hide' | 'off';
  /** 차 점 보간 (ms). 0이면 끔. VM 30Hz 사이를 메운다 */
  interpolationMs: number;
  /** 등장: draw = 선 그리기 / fade / none */
  reveal: 'draw' | 'fade' | 'none';
  // 헤일로
  haloCorner: boolean;
  /** 다음 코너를 이 거리(m) 앞부터 보여 준다 (코너별 haloPreviewM이 있으면 그게 먼저) */
  haloPreviewM: number;
  haloIcon: 'arrow' | 'chevron';
  haloTransition: boolean;
  haloShowNext: boolean;
  haloShowDistance: boolean;
  /** 헤일로 TURN 칸 아래 코너 이름 (이름이 없는 코너는 TURN N만) */
  haloCornerName: boolean;
  // 마샬 구간·레이스 통제
  showMarshalZones: boolean;
  showLocalYellowFlags: boolean;
  showBlueFlags: boolean;
  showGreenFlagTransition: boolean;
  showIncidentMarkers: boolean;
  showEstimatedIncidents: boolean;
  showFlagLocationLabels: boolean;
  showSafetyCarStatus: boolean;
  showVirtualSafetyCarStatus: boolean;
  yellowZoneColor: string;
  yellowZoneWidth: number;
  yellowZoneOpacity: number;
  yellowZoneGlow: number;
  /** 순위표 황색기 띠 아래 줄: location = 위치 (SECTOR 2 — TURN 7) / hazard = 중계 문구 TRACK HAZARD */
  towerYellowText: 'location' | 'hazard';
  flagEnterDurationMs: number;
  flagExitDurationMs: number;
  incidentMarkerDurationMs: number;
}

export const TRACK_STYLE_DEFAULT: TrackStyle = {
  mode: 'auto', rotation: 0, mirror: false,
  // 2026-12-17 실측 (2026 아부다비·2025 호주 중계): 크기는 모두 화면 px (지도 크기와 무관)
  lineWidth: 11, lineStyle: 'double', lineColor: '#f8f8f8', lineOpacity: 1, showPit: false, pitColor: '#8b8f9c',
  markerSize: 15, labels: 'priority', labelSize: 24, highlight: 'ring',
  showCorners: true, showCornerNames: false, cornerNameLang: 'en', showAutoCorners: false, cornerSize: 13, showSectors: false, showDrs: false, showDirection: false,
  labelCollision: 'avoid', interpolationMs: 120, reveal: 'none', // 실제 중계는 선을 그리지 않고 투명도만 바뀐다 (방송 화면 .tm 실측)
  haloCorner: true, haloPreviewM: 200, haloIcon: 'arrow', haloTransition: true, haloShowNext: true, haloShowDistance: false, haloCornerName: true,
  showMarshalZones: true, showLocalYellowFlags: true, showBlueFlags: false, showGreenFlagTransition: true,
  showIncidentMarkers: true, showEstimatedIncidents: false, showFlagLocationLabels: false, towerYellowText: 'location',
  showSafetyCarStatus: true, showVirtualSafetyCarStatus: true,
  yellowZoneColor: '#fcd229', yellowZoneWidth: 11, yellowZoneOpacity: 1, yellowZoneGlow: 0,
  flagEnterDurationMs: 600, flagExitDurationMs: 500, incidentMarkerDurationMs: 20000,
};

export type StyleField =
  | { key: keyof TrackStyle; label: string; kind: 'bool'; group: string }
  | { key: keyof TrackStyle; label: string; kind: 'num'; min: number; max: number; step: number; group: string }
  | { key: keyof TrackStyle; label: string; kind: 'color'; group: string }
  | { key: keyof TrackStyle; label: string; kind: 'pick'; options: [string, string][]; group: string };

/** 설정 창·서킷 편집기가 이 목록으로 입력칸을 만든다 */
export const TRACK_STYLE_FIELDS: StyleField[] = [
  { key: 'mode', label: '표시 모드', kind: 'pick', group: 'map', options: [['auto', '자동 (상황에 맞게)'], ['broadcast', 'BROADCAST'], ['qualifying', 'QUALIFYING'], ['battle', 'BATTLE'], ['circuitGuide', 'CIRCUIT GUIDE'], ['raceControl', 'RACE CONTROL'], ['pitStrategy', 'PIT STRATEGY'], ['minimal', 'MINIMAL']] },
  { key: 'rotation', label: '지도 회전 (도)', kind: 'num', min: -180, max: 180, step: 0.1, group: 'map' },
  { key: 'mirror', label: '좌우 뒤집기 (표시만)', kind: 'bool', group: 'map' },
  { key: 'lineWidth', label: '트랙 선 두께', kind: 'num', min: 2, max: 30, step: 0.5, group: 'map' },
  { key: 'lineStyle', label: '트랙 선 모양', kind: 'pick', group: 'map', options: [['double', '두 줄 도로 (중계)'], ['single', '한 줄']] },
  { key: 'lineColor', label: '트랙 선 색', kind: 'color', group: 'map' },
  { key: 'lineOpacity', label: '트랙 선 불투명도', kind: 'num', min: 0.1, max: 1, step: 0.05, group: 'map' },
  { key: 'showPit', label: '피트레인 표시', kind: 'bool', group: 'map' },
  { key: 'pitColor', label: '피트레인 색', kind: 'color', group: 'map' },
  { key: 'markerSize', label: '드라이버 점 크기', kind: 'num', min: 6, max: 30, step: 1, group: 'map' },
  { key: 'labels', label: '이름표', kind: 'pick', group: 'map', options: [['all', '모두 (겹치면 숨김)'], ['priority', '비추는 차·선두·배틀'], ['focus', '비추는 차만'], ['none', '끄기']] },
  { key: 'labelSize', label: '이름표 크기', kind: 'num', min: 12, max: 44, step: 1, group: 'map' },
  { key: 'highlight', label: '비추는 차 강조', kind: 'pick', group: 'map', options: [['ring', '흰 테두리 + 크게'], ['glow', '빛'], ['grow', '크게만']] },
  { key: 'labelCollision', label: '이름표 겹침 처리', kind: 'pick', group: 'map', options: [['avoid', '자리 옮기기 (안 되면 숨김)'], ['hide', '겹치면 숨김'], ['off', '그대로']] },
  { key: 'interpolationMs', label: '차 움직임 보간 (ms)', kind: 'num', min: 0, max: 400, step: 10, group: 'map' },
  { key: 'reveal', label: '등장 모션', kind: 'pick', group: 'map', options: [['draw', '선 그리기'], ['fade', '페이드'], ['none', '없음']] },
  { key: 'showCorners', label: '코너 번호 표시', kind: 'bool', group: 'map' },
  { key: 'showCornerNames', label: '코너 이름 표시 (이름 있는 코너만)', kind: 'bool', group: 'map' },
  { key: 'cornerNameLang', label: '코너 이름 언어 (트랙맵·헤일로)', kind: 'pick', group: 'map', options: [['en', '원어 (SPOON CURVE)'], ['ko', '한국어 (스푼 커브)']] },
  { key: 'showAutoCorners', label: '자동 후보 코너 번호도 표시', kind: 'bool', group: 'map' },
  { key: 'cornerSize', label: '코너 번호 크기', kind: 'num', min: 8, max: 40, step: 1, group: 'map' },
  { key: 'showSectors', label: '섹터 경계 표시', kind: 'bool', group: 'map' },
  { key: 'showDrs', label: 'DRS 구간 표시', kind: 'bool', group: 'map' },
  { key: 'showDirection', label: '주행 방향 화살표', kind: 'bool', group: 'map' },
  { key: 'haloCorner', label: '헤일로 코너 표시', kind: 'bool', group: 'halo' },
  { key: 'haloPreviewM', label: '다음 코너 표시 거리 (m)', kind: 'num', min: 0, max: 800, step: 10, group: 'halo' },
  { key: 'haloIcon', label: '방향 아이콘', kind: 'pick', group: 'halo', options: [['arrow', '휘어진 화살표'], ['chevron', '꺾쇠']] },
  { key: 'haloTransition', label: '코너 전환 애니메이션', kind: 'bool', group: 'halo' },
  { key: 'haloShowNext', label: '지금 코너가 끝나면 다음 코너 미리', kind: 'bool', group: 'halo' },
  { key: 'haloShowDistance', label: '다음 코너까지 남은 거리', kind: 'bool', group: 'halo' },
  { key: 'haloCornerName', label: '코너 이름 (이름 없으면 TURN N만)', kind: 'bool', group: 'halo' },
  { key: 'showMarshalZones', label: '마샬 구간 상태 표시', kind: 'bool', group: 'flags' },
  { key: 'showLocalYellowFlags', label: '구간 황색기', kind: 'bool', group: 'flags' },
  { key: 'showBlueFlags', label: '구간 청색기', kind: 'bool', group: 'flags' },
  { key: 'showGreenFlagTransition', label: '해제 때 잠깐 녹색 (연출)', kind: 'bool', group: 'flags' },
  { key: 'showFlagLocationLabels', label: '황색기 위치 이름 (TURN 7 등)', kind: 'bool', group: 'flags' },
  { key: 'showIncidentMarkers', label: '확인된 사고 마커 (리타이어·충돌 이벤트)', kind: 'bool', group: 'flags' },
  { key: 'showEstimatedIncidents', label: '추정 사고 후보 (황색 구간 정차 차)', kind: 'bool', group: 'flags' },
  { key: 'showSafetyCarStatus', label: 'SC 상태', kind: 'bool', group: 'flags' },
  { key: 'showVirtualSafetyCarStatus', label: 'VSC 상태', kind: 'bool', group: 'flags' },
  { key: 'towerYellowText', label: '순위표 황색기 아래 줄', kind: 'pick', group: 'flags', options: [['location', '위치 (SECTOR 2 — TURN 7)'], ['hazard', 'TRACK HAZARD (중계 문구)']] },
  { key: 'yellowZoneColor', label: '황색 구간 색', kind: 'color', group: 'flags' },
  { key: 'yellowZoneWidth', label: '황색 구간 두께', kind: 'num', min: 4, max: 40, step: 1, group: 'flags' },
  { key: 'yellowZoneOpacity', label: '황색 구간 불투명도', kind: 'num', min: 0.2, max: 1, step: 0.05, group: 'flags' },
  { key: 'yellowZoneGlow', label: '황색 구간 빛', kind: 'num', min: 0, max: 1, step: 0.05, group: 'flags' },
  { key: 'flagEnterDurationMs', label: '발령 애니메이션 (ms)', kind: 'num', min: 0, max: 3000, step: 50, group: 'flags' },
  { key: 'flagExitDurationMs', label: '해제 애니메이션 (ms)', kind: 'num', min: 0, max: 3000, step: 50, group: 'flags' },
  { key: 'incidentMarkerDurationMs', label: '사고 마커 유지 (ms)', kind: 'num', min: 2000, max: 120000, step: 1000, group: 'flags' },
];

const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

/** 형식에 맞는 값만 남긴다. partial=true면 빠진 항목은 빼고(서킷 덮어쓰기), false면 기본값으로 채운다 */
export function sanitizeStyle(raw: unknown, partial: true): Partial<TrackStyle>;
export function sanitizeStyle(raw: unknown, partial: false, base?: TrackStyle): TrackStyle;
export function sanitizeStyle(raw: unknown, partial: boolean, base: TrackStyle = TRACK_STYLE_DEFAULT): Partial<TrackStyle> | TrackStyle {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = partial ? {} : { ...base };
  for (const f of TRACK_STYLE_FIELDS) {
    const v = r[f.key];
    if (v === undefined) continue;
    if (f.kind === 'bool' && typeof v === 'boolean') out[f.key] = v;
    else if (f.kind === 'num' && typeof v === 'number' && Number.isFinite(v)) out[f.key] = Math.min(f.max, Math.max(f.min, v));
    else if (f.kind === 'color' && isColor(v)) out[f.key] = v.toLowerCase();
    else if (f.kind === 'pick' && typeof v === 'string' && f.options.some(([k]) => k === v)) out[f.key] = v;
  }
  return out as Partial<TrackStyle> | TrackStyle;
}

/** 엔진이 읽는 전역 기본값 (applySettings가 바꾼다) */
export const TRACK_STYLE: TrackStyle = { ...TRACK_STYLE_DEFAULT };

export function effectiveStyle(circuit: Partial<TrackStyle> | undefined | null, global: TrackStyle = TRACK_STYLE): TrackStyle {
  return { ...global, ...(circuit ?? {}) };
}
