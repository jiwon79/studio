import source from './assets/network.json';

export type LineId = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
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
};

export type Route = {
  line: LineId;
  branch?: string;
  loop?: boolean;
  path: PathPoint[];
  stations: Station[];
};

export type Network = {
  lines: { id: LineId; color: string }[];
  routes: Route[];
  /** 갈아탈 수 있는 역끼리 묶은 [노선 순서, 역 순서] 목록 */
  transfers: [number, number][][];
  water: { outer: [number, number][]; holes: [number, number][][] }[];
};

export const network = source as unknown as Network;

/** 심도정보가 일부 구간만 공개된 노선 */
const PARTIAL: ReadonlySet<LineId> = new Set(['1', '3', '4', '7', '8', '9']);

export const stationDepth = (station: Station): number => station.ground - station.rail;

/** 남위례처럼 레일이 땅보다 조금 낮아도 지상역인 곳이 있다. */
export const isUnderground = (station: Station): boolean => !station.above && stationDepth(station) >= 1;

/** 땅에서 레일까지의 거리를 읽기 쉬운 말로 바꾼다. */
export function depthLabel(station: Station): string {
  const depth = Math.round(stationDepth(station));
  if (isUnderground(station)) return `지하 ${depth}m`;
  return depth <= -1 ? `지상 ${-depth}m` : '지상';
}

export function lineStations(line: LineId, { routes }: Network = network): Station[] {
  const byName = new Map<string, Station>();
  for (const route of routes) {
    if (route.line !== line) continue;
    for (const station of route.stations) {
      const known = byName.get(station.name);
      if (!known || stationDepth(station) > stationDepth(known)) byName.set(station.name, station);
    }
  }
  return [...byName.values()];
}

export function describeLine(line: LineId, source: Network = network): [string, string] {
  const main = source.routes.find((route) => route.line === line && !route.branch);
  if (!main) throw new Error(`${line}호선이 없습니다.`);
  const branches = source.routes.filter((route) => route.line === line && route.branch).map((route) => route.branch);
  const stations = lineStations(line, source);
  const above = stations.filter((station) => station.above).length;
  const deepest = stations.reduce((a, b) => (stationDepth(b) > stationDepth(a) ? b : a));

  const first = main.stations[0].name;
  const last = main.stations[main.stations.length - 1].name;
  const span = main.loop ? '한 바퀴 도는 순환선' : `${first}~${last}`;
  const scope = PARTIAL.has(line) ? `깊이가 공개된 ${span} 구간` : [span, ...branches].join(', ');
  const level = above === 0 ? '모두 지하역' : `지하역 ${stations.length - above}개, 지상역 ${above}개`;
  return [`${scope}. 역 ${stations.length}개, ${level}.`, `가장 깊은 역은 ${deepest.name}, 땅에서 레일까지 ${Math.round(stationDepth(deepest))}m.`];
}
