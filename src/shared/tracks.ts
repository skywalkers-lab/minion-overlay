/**
 * 트랙 ID (명세 부록 Track IDs) → 대회 이름, 도시, 나라, 국기 코드.
 * 세션 정보 띠와 트랙 지도 캐시 키에 쓴다. 국기 이미지는 저장소에 넣지 않고 /assets/flags/<code>.png 가 있으면 쓴다.
 */
export interface TrackInfo {
  /** 대회 이름 (중계 표기, 대문자) */
  event: string;
  city: string;
  country: string;
  /** ISO 3166-1 alpha-2 소문자 */
  flag: string;
  /** 국기가 없을 때 쓰는 대표 색 3개 (왼→오 또는 위→아래) */
  colors: [string, string, string];
}

const T = (event: string, city: string, country: string, flag: string, colors: [string, string, string]): TrackInfo => ({ event, city, country, flag, colors });

export const TRACKS: Record<number, TrackInfo> = {
  0: T('AUSTRALIAN GRAND PRIX', 'Melbourne', 'Australia', 'au', ['#012169', '#ffffff', '#e4002b']),
  2: T('CHINESE GRAND PRIX', 'Shanghai', 'China', 'cn', ['#ee1c25', '#ffff00', '#ee1c25']),
  3: T('BAHRAIN GRAND PRIX', 'Sakhir', 'Bahrain', 'bh', ['#ffffff', '#ce1126', '#ce1126']),
  4: T('GRAN PREMIO DE BARCELONA-CATALUNYA', 'Barcelona', 'Spain', 'es', ['#aa151b', '#f1bf00', '#aa151b']),
  5: T('GRAND PRIX DE MONACO', 'Monte Carlo', 'Monaco', 'mc', ['#ce1126', '#ffffff', '#ffffff']),
  6: T('GRAND PRIX DU CANADA', 'Montréal', 'Canada', 'ca', ['#d80621', '#ffffff', '#d80621']),
  7: T('BRITISH GRAND PRIX', 'Silverstone', 'United Kingdom', 'gb', ['#012169', '#ffffff', '#c8102e']),
  9: T('HUNGARIAN GRAND PRIX', 'Budapest', 'Hungary', 'hu', ['#ce2939', '#ffffff', '#477050']),
  10: T('BELGIAN GRAND PRIX', 'Spa-Francorchamps', 'Belgium', 'be', ['#000000', '#fdda24', '#ef3340']),
  11: T("GRAN PREMIO D'ITALIA", 'Monza', 'Italy', 'it', ['#009246', '#ffffff', '#ce2b37']),
  12: T('SINGAPORE GRAND PRIX', 'Singapore', 'Singapore', 'sg', ['#ef3340', '#ffffff', '#ffffff']),
  13: T('JAPANESE GRAND PRIX', 'Suzuka', 'Japan', 'jp', ['#ffffff', '#bc002d', '#ffffff']),
  14: T('ABU DHABI GRAND PRIX', 'Yas Marina', 'United Arab Emirates', 'ae', ['#ff0000', '#00732f', '#000000']),
  15: T('UNITED STATES GRAND PRIX', 'Austin', 'United States', 'us', ['#3c3b6e', '#ffffff', '#b22234']),
  16: T('GRANDE PRÊMIO DE SÃO PAULO', 'São Paulo', 'Brazil', 'br', ['#009c3b', '#ffdf00', '#002776']),
  17: T('AUSTRIAN GRAND PRIX', 'Spielberg', 'Austria', 'at', ['#ed2939', '#ffffff', '#ed2939']),
  19: T('GRAN PREMIO DE LA CIUDAD DE MÉXICO', 'Mexico City', 'Mexico', 'mx', ['#006847', '#ffffff', '#ce1126']),
  20: T('AZERBAIJAN GRAND PRIX', 'Baku', 'Azerbaijan', 'az', ['#0092bc', '#e4002b', '#00af66']),
  26: T('DUTCH GRAND PRIX', 'Zandvoort', 'Netherlands', 'nl', ['#ae1c28', '#ffffff', '#21468b']),
  27: T("GRAN PREMIO DELL'EMILIA-ROMAGNA", 'Imola', 'Italy', 'it', ['#009246', '#ffffff', '#ce2b37']),
  29: T('SAUDI ARABIAN GRAND PRIX', 'Jeddah', 'Saudi Arabia', 'sa', ['#006c35', '#ffffff', '#006c35']),
  30: T('MIAMI GRAND PRIX', 'Miami', 'United States', 'us', ['#3c3b6e', '#ffffff', '#b22234']),
  31: T('LAS VEGAS GRAND PRIX', 'Las Vegas', 'United States', 'us', ['#3c3b6e', '#ffffff', '#b22234']),
  32: T('QATAR GRAND PRIX', 'Lusail', 'Qatar', 'qa', ['#ffffff', '#8a1538', '#8a1538']),
  39: T('BRITISH GRAND PRIX', 'Silverstone', 'United Kingdom', 'gb', ['#012169', '#ffffff', '#c8102e']),
  40: T('AUSTRIAN GRAND PRIX', 'Spielberg', 'Austria', 'at', ['#ed2939', '#ffffff', '#ed2939']),
  41: T('DUTCH GRAND PRIX', 'Zandvoort', 'Netherlands', 'nl', ['#ae1c28', '#ffffff', '#21468b']),
  42: T('GRAN PREMIO DE ESPAÑA', 'Madrid', 'Spain', 'es', ['#aa151b', '#f1bf00', '#aa151b']),
};

export function trackInfo(trackId: number | undefined): TrackInfo | null {
  return trackId === undefined ? null : TRACKS[trackId] ?? null;
}

/** 국기 파일 이름 → 국기 코드. 영어·스페인어(VymaxCore 국기 폴더) 이름을 받는다 */
const FLAG_ALIASES: Record<string, string> = {
  australia: 'au', china: 'cn', bahrain: 'bh', barein: 'bh', spain: 'es', espana: 'es', monaco: 'mc', canada: 'ca',
  'united kingdom': 'gb', 'great britain': 'gb', uk: 'gb', 'reino unido': 'gb', 'gran bretana': 'gb', hungary: 'hu', hungria: 'hu',
  belgium: 'be', belgica: 'be', italy: 'it', italia: 'it', singapore: 'sg', singapur: 'sg', japan: 'jp', japon: 'jp',
  'united arab emirates': 'ae', uae: 'ae', 'emiratos arabes unidos': 'ae', 'abu dhabi': 'ae', 'united states': 'us', usa: 'us', 'estados unidos': 'us',
  brazil: 'br', brasil: 'br', austria: 'at', mexico: 'mx', azerbaijan: 'az', azerbaiyan: 'az', netherlands: 'nl', 'paises bajos': 'nl', holland: 'nl',
  'saudi arabia': 'sa', 'arabia saudita': 'sa', 'arabia saudi': 'sa', qatar: 'qa', catar: 'qa',
};

export function flagCodeOf(fileBase: string): string | null {
  const key = fileBase.replace(/\.[a-z]+$/i, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (/^[a-z]{2}$/.test(key)) return key;
  return FLAG_ALIASES[key] ?? null;
}

/**
 * /tracker/ 배경 그림 이름 (사용자 자기 그림, 2560×1440 PNG: 'Las Vegas.png' → las-vegas). 에셋 칸 tracker/<이름>.png.
 * 같은 서킷의 역방향 레이아웃은 같은 그림을 쓴다. 게임에 없는 서킷 이름도 받아 둔다 (가져오기에서 버리지 않게).
 */
export const TRACK_ART_SLUGS = ['abu-dhabi', 'australia', 'austria', 'bahrain', 'baku', 'brazil', 'canada', 'catalunya', 'china', 'hungary', 'imola', 'japan', 'jeddah', 'las-vegas', 'madrid', 'mexico', 'miami', 'monaco', 'monza', 'portimao', 'qatar', 'sepang', 'silverstone', 'singapore', 'sochi', 'spa', 'texas', 'turkey', 'zandvoort'] as const;
export const TRACK_ART: Record<number, (typeof TRACK_ART_SLUGS)[number]> = {
  0: 'australia', 2: 'china', 3: 'bahrain', 4: 'catalunya', 5: 'monaco', 6: 'canada', 7: 'silverstone', 9: 'hungary', 10: 'spa', 11: 'monza',
  12: 'singapore', 13: 'japan', 14: 'abu-dhabi', 15: 'texas', 16: 'brazil', 17: 'austria', 19: 'mexico', 20: 'baku', 26: 'zandvoort', 27: 'imola',
  29: 'jeddah', 30: 'miami', 31: 'las-vegas', 32: 'qatar', 39: 'silverstone', 40: 'austria', 41: 'zandvoort', 42: 'madrid',
};
/** 파일 이름 → 그림 이름 ('Abu Dhabi.png', 'abu_dhabi.png', 'Las-Vegas.PNG') */
export function trackArtSlug(file: string): string | null {
  const s = file.replace(/\.png$/i, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return (TRACK_ART_SLUGS as readonly string[]).includes(s) ? s : null;
}
