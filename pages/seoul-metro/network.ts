import source from './assets/network.json';

/** '1'~'9' 또는 bundang, airport 같은 이름 */
export type LineId = string;
/** 동쪽 km, 북쪽 km, 해발고도 m */
export type PathPoint = [number, number, number];

export type Station = {
  name: string;
  en: string;
  /** 노선 경로에서 이 역이 놓인 점의 순서 */
  at: number;
  /** 레일 해발고도 m */
  rail: number;
  /** 지반 해발고도 m */
  ground: number;
  /** 지상역·고가역 */
  above: boolean;
  /** 공개된 자료가 없어 지형과 터널 정보로 추정한 높이 */
  guess?: boolean;
};

export type Route = {
  line: LineId;
  branch?: string;
  loop?: boolean;
  path: PathPoint[];
  stations: Station[];
};

export type Network = {
  lines: { id: LineId; name: string; short: string; color: string }[];
  routes: Route[];
  /** 갈아탈 수 있는 역끼리 묶은 [노선 순서, 역 순서] 목록 */
  transfers: [number, number][][];
  water: { outer: [number, number][]; holes: [number, number][][] }[];
};

export const network = source as unknown as Network;

/** 끝을 잘라 일부만 그린 노선 */
const TRIMMED: ReadonlySet<LineId> = new Set(['1', 'gyeongui', 'airport', 'gyeongchun']);

export const stationDepth = (station: Station): number => station.ground - station.rail;

/** 남위례처럼 레일이 땅보다 조금 낮아도 지상역인 곳이 있다. */
export const isUnderground = (station: Station): boolean => !station.above && stationDepth(station) >= 1;

/** 땅에서 레일까지의 거리를 읽기 쉬운 말로 바꾼다. */
export function depthLabel(station: Station): string {
  const depth = Math.round(stationDepth(station));
  // 추정한 깊이는 5m쯤 틀릴 수 있어 5m 단위로만 말한다.
  if (isUnderground(station)) return station.guess ? `지하 약 ${Math.max(5, Math.round(depth / 5) * 5)}m` : `지하 ${depth}m`;
  if (station.guess) return '지상';
  return depth <= -1 ? `지상 ${-depth}m` : '지상';
}

export function lineStations(line: LineId, { routes }: Network = network): Station[] {
  const byName = new Map<string, Station>();
  for (const route of routes) {
    if (route.line !== line) continue;
    for (const station of route.stations) {
      const known = byName.get(station.name);
      if (!known || (known.guess && !station.guess) || (known.guess === station.guess && stationDepth(station) > stationDepth(known))) byName.set(station.name, station);
    }
  }
  return [...byName.values()];
}

export function describeLine(line: LineId, source: Network = network): [string, string] {
  const main = source.routes.find((route) => route.line === line && !route.branch);
  if (!main) throw new Error(`${line} 노선이 없습니다.`);
  const branches = source.routes.filter((route) => route.line === line && route.branch).map((route) => route.branch);
  const stations = lineStations(line, source);
  const above = stations.filter((station) => station.above).length;
  const measured = stations.filter((station) => !station.guess);

  const first = main.stations[0].name;
  const last = main.stations[main.stations.length - 1].name;
  const span = [main.loop ? '한 바퀴 도는 순환선' : `${first}~${last}`, ...branches].join(', ') + (TRIMMED.has(line) ? ' 구간' : '');
  const below = stations.length - above;
  const level = above === 0 ? '모두 지하역' : below === 0 ? '모두 지상역' : `지하 ${below}개, 지상 ${above}개`;
  const summary = `${span}. 역 ${stations.length}개, ${level}.`;
  if (measured.length === 0) return [summary, '높이는 승강장 층수와 지형으로 추정했습니다.'];

  const deepest = measured.reduce((a, b) => (stationDepth(b) > stationDepth(a) ? b : a));
  const depth = Math.round(stationDepth(deepest));
  if (measured.length === stations.length) return [summary, `가장 깊은 역은 ${deepest.name}, 땅에서 레일까지 ${depth}m.`];
  return [summary, `높이는 실측 ${measured.length}개, 추정 ${stations.length - measured.length}개. 실측 최고 깊이는 ${deepest.name} ${depth}m.`];
}
