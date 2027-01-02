/** 선 아이콘 (16×16, 직접 그림) */
import { svg } from './dom.ts';

const P: Record<string, string> = {
  play: 'M5 3.2v9.6l7.6-4.8z', pause: 'M5 3.5v9M11 3.5v9', stop: 'M4 4h8v8H4z',
  first: 'M4 3.5v9M12 3.8 6.4 8l5.6 4.2z', last: 'M12 3.5v9M4 3.8 9.6 8 4 12.2z', prev: 'M10.5 3.8 5.5 8l5 4.2', next: 'M5.5 3.8 10.5 8l-5 4.2',
  loop: 'M3 7.5A3.5 3.5 0 0 1 6.5 4H12M10 2l2 2-2 2M13 8.5A3.5 3.5 0 0 1 9.5 12H4M6 14l-2-2 2-2',
  volume: 'M2.5 6.2v3.6H5L8.5 13V3L5 6.2zM10.8 5.5a3.6 3.6 0 0 1 0 5M12.6 3.7a6 6 0 0 1 0 8.6', mute: 'M2.5 6.2v3.6H5L8.5 13V3L5 6.2zM11 6l3.5 4M14.5 6 11 10',
  plus: 'M8 3v10M3 8h10', minus: 'M3 8h10', x: 'M4 4l8 8M12 4l-8 8', check: 'M3.2 8.4 6.5 11.6 12.8 4.6',
  trash: 'M3 4.5h10M6.2 4.5V3h3.6v1.5M4.3 4.5l.6 8.5h6.2l.6-8.5M6.8 7v3.6M9.2 7v3.6', copy: 'M5.5 5.5h7.5v8H5.5zM3 10.5v-8h7.5',
  undo: 'M6.2 3.5 3 6.5l3.2 3M3.2 6.5h6.1a3.4 3.4 0 0 1 0 6.8H6', redo: 'M9.8 3.5 13 6.5l-3.2 3M12.8 6.5H6.7a3.4 3.4 0 0 0 0 6.8H10',
  eye: 'M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8zM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z', eyeOff: 'M2.5 2.5l11 11M6 4.2A6 6 0 0 1 8 3.8c4 0 6.2 4.2 6.2 4.2a11 11 0 0 1-2 2.6M9.9 11.9A6 6 0 0 1 8 12.2C4 12.2 1.8 8 1.8 8a11 11 0 0 1 2.3-2.8',
  lock: 'M4 7.2h8v6H4zM5.6 7.2V5.1a2.4 2.4 0 0 1 4.8 0v2.1', unlock: 'M4 7.2h8v6H4zM5.6 7.2V5.1a2.4 2.4 0 0 1 4.6-.9',
  link: 'M6.8 9.2a2.4 2.4 0 0 0 3.4 0l2.2-2.2A2.4 2.4 0 0 0 9 3.6l-.8.8M9.2 6.8a2.4 2.4 0 0 0-3.4 0L3.6 9A2.4 2.4 0 0 0 7 12.4l.8-.8',
  film: 'M2.5 3.5h11v9h-11zM5 3.5v9M11 3.5v9M2.5 6.5H5M2.5 9.5H5M11 6.5h2.5M11 9.5h2.5', image: 'M2.5 3.5h11v9h-11zM2.8 11.5 6.3 8l2.3 2.2 2-1.8 2.6 2.6M10.4 6.2h.01',
  layers: 'M8 2.8 14 6 8 9.2 2 6zM2.6 8.6 8 11.5l5.4-2.9M2.6 11 8 13.9l5.4-2.9', user: 'M8 2.8a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM3 13.5c.4-2.6 2.3-4 5-4s4.6 1.4 5 4', team: 'M5.6 3.4a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM1.8 12.6c.3-2.1 1.8-3.2 3.8-3.2s3.5 1.1 3.8 3.2M10.4 3.7a2 2 0 0 1 0 3.9M11.4 9.6c1.6.3 2.6 1.3 2.8 3',
  table: 'M2.5 3.5h11v9h-11zM2.5 6.5h11M2.5 9.5h11M6.5 3.5v9', flag: 'M4 14V2.8M4 3.2c3-1.4 5 1.4 8.5 0v6C9 10.6 7 7.8 4 9.2', marker: 'M4.5 2.8h7v7L8 13.2 4.5 9.8z', scissors: 'M4 3.2l8 8M12 3.2l-8 8M3.6 11a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM12.4 11a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z',
  magnet: 'M4 3v5a4 4 0 0 0 8 0V3h-2.6v5a1.4 1.4 0 0 1-2.8 0V3zM4 5.4h2.6M9.4 5.4H12', right: 'M6 3.8 10.2 8 6 12.2', down: 'M3.8 6 8 10.2 12.2 6', up: 'M3.8 10 8 5.8 12.2 10',
  search: 'M7 2.8a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4zM10.2 10.2l3.3 3.3', settings: 'M8 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM8 1.8v1.9M8 12.3v1.9M1.8 8h1.9M12.3 8h1.9M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4',
  download: 'M8 2.8v7M5 7l3 3 3-3M3 13.2h10', upload: 'M8 10V3M5 5.8l3-3 3 3M3 13.2h10', folder: 'M2.2 4h4l1.3 1.6h6.3v7H2.2z', save: 'M3 3h8l2 2v8H3zM5.2 3v3.4h5V3M5 13V9.4h6V13', file: 'M4 2.5h5.4L12 5.1v8.4H4zM9.2 2.7v2.6h2.6',
  warn: 'M8 2.8 14.2 13H1.8zM8 6.6v3M8 11.3v.2', dots: 'M3.5 8h.01M8 8h.01M12.5 8h.01', grip: 'M6 4h.01M6 8h.01M6 12h.01M10 4h.01M10 8h.01M10 12h.01', zap: 'M9 2 4 9h3.6L7 14l5-7H8.4z', swap: 'M4.5 3v9.5M2.3 10.3l2.2 2.3 2.2-2.3M11.5 13V3.5M9.3 5.7l2.2-2.3 2.2 2.3', clock: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.2l2.2 1.4', fit: 'M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3', key: 'M8 2.6 13.4 8 8 13.4 2.6 8z', wave: 'M2 8h1.5l1.2-4 2 8 2-9.5 1.8 7.5 1-2H14', target: 'M8 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3', scene: 'M2.5 4h11v8h-11zM6 4v8M2.5 8H6',
};
export type IconName = keyof typeof P;
const FILLED = new Set(['play', 'stop', 'first', 'last', 'marker']);

export function icon(name: string, size = 16): SVGElement {
  const d = P[name];
  if (!d) throw new Error(`아이콘 없음: ${name}`);
  const dots = name === 'dots' || name === 'grip';
  return svg('svg', { viewBox: '0 0 16 16', width: size, height: size, fill: FILLED.has(name) ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': dots ? 2 : 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ico', 'aria-hidden': 'true' }, svg('path', { d }));
}
