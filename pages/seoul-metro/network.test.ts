import { expect, test } from 'vitest';
import { depthLabel, describeLine, lineStations, network, stationDepth } from './network';

const station = (line: string, name: string) => {
  const found = network.routes.filter((route) => route.line === line).flatMap((route) => route.stations).find((item) => item.name === name);
  if (!found) throw new Error(`${line}호선 ${name}이 없습니다.`);
  return found;
};

test('원본 심도정보의 레일 높이를 해발고도로 옮긴다', () => {
  // 산성: 지반고 208.65, 레일면고 152.86. 두 값 모두 해발고도에 100.3m를 더한 값이다.
  expect(station('8', '산성').rail).toBeCloseTo(52.56, 2);
  expect(stationDepth(station('8', '산성'))).toBeCloseTo(55.79, 2);
  expect(depthLabel(station('8', '산성'))).toBe('지하 56m');
  expect(depthLabel(station('2', '당산'))).toBe('지상 10m');
  // 레일이 땅보다 1.07m 낮지만 지상역이다.
  expect(depthLabel(station('8', '남위례'))).toBe('지상');
});

test('경로는 모든 역의 레일 높이를 지나고 역 사이에서 두 역의 높이를 벗어나지 않는다', () => {
  for (const { line, path, stations } of network.routes) {
    expect(stations[0].at).toBe(0);
    expect(stations[stations.length - 1].at).toBe(path.length - 1);
    stations.forEach((current, index) => {
      expect(path[current.at][2], `${line}호선 ${current.name}`).toBeCloseTo(current.rail, 1);
      const next = stations[index + 1];
      if (!next) return;
      const heights = path.slice(current.at, next.at + 1).map((point) => point[2]);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(Math.min(current.rail, next.rail) - 0.02);
      expect(Math.max(...heights)).toBeLessThanOrEqual(Math.max(current.rail, next.rail) + 0.02);
    });
  }
});

test('경로는 끊긴 곳 없이 이어진다', () => {
  for (const { line, path } of network.routes) {
    for (let index = 1; index < path.length; index += 1) {
      const gap = Math.hypot(path[index][0] - path[index - 1][0], path[index][1] - path[index - 1][1]);
      expect(gap, `${line}호선 ${index}번째 점`).toBeLessThan(0.1);
    }
  }
});

test('갈아타는 역은 걸어갈 수 있는 거리 안에 있다', () => {
  for (const members of network.transfers) {
    const points = members.map(([route, index]) => network.routes[route].path[network.routes[route].stations[index].at]);
    for (const point of points) expect(Math.hypot(point[0] - points[0][0], point[1] - points[0][1])).toBeLessThan(0.6);
  }
});

test('지선과 본선이 만나는 역은 한 번만 센다', () => {
  expect(lineStations('2')).toHaveLength(51);
  expect(lineStations('2').filter((item) => item.above)).toHaveLength(13);
});

test('일부 구간만 그린 노선은 안내문에 그 사실을 밝힌다', () => {
  expect(describeLine('1')[0]).toBe('깊이가 공개된 서울역~청량리 구간. 역 10개, 모두 지하역.');
  expect(describeLine('5')).toEqual(['방화~하남검단산, 마천지선. 역 56개, 모두 지하역.', '가장 깊은 역은 신금호, 땅에서 레일까지 43m.']);
});
