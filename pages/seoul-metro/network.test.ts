import { expect, test } from 'vitest';
import { depthLabel, describeLine, lineStations, network, stationDepth } from './network';

const station = (line: string, name: string) => {
  const found = network.routes.filter((route) => route.line === line).flatMap((route) => route.stations).find((item) => item.name === name);
  if (!found) throw new Error(`${line} ${name}이 없습니다.`);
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

test('경로는 모든 역의 레일 높이를 지나고, 실측 구간에서는 두 역의 높이를 벗어나지 않는다', () => {
  for (const { line, path, stations } of network.routes) {
    expect(stations[0].at).toBe(0);
    expect(stations[stations.length - 1].at).toBe(path.length - 1);
    stations.forEach((current, index) => {
      expect(path[current.at][2], `${line}호선 ${current.name}`).toBeCloseTo(current.rail, 1);
      const next = stations[index + 1];
      // 추정 구간은 강이나 낮은 땅을 피해 역 사이에서 더 내려가기도 한다.
      if (!next || current.guess || next.guess) return;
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

test('공개된 높이는 추정값으로 덮어쓰지 않는다', () => {
  const all = network.routes.flatMap((route) => route.stations);
  expect(all.filter((item) => !item.guess)).toHaveLength(294);
  expect(station('1', '서울역').guess).toBeUndefined();
  expect(station('1', '남영').guess).toBe(true);
});

test('추정한 선로도 지하에서는 땅 아래에 있고 경사가 급하지 않다', () => {
  for (const { line, path, stations } of network.routes) {
    for (const item of stations) {
      if (item.guess && !item.above) expect(stationDepth(item), `${line} ${item.name}`).toBeGreaterThan(5);
    }
    for (let index = 1; index < path.length; index += 1) {
      const run = Math.hypot(path[index][0] - path[index - 1][0], path[index][1] - path[index - 1][1]);
      expect(Math.abs(path[index][2] - path[index - 1][2]), `${line} ${index}번째 점`).toBeLessThan(Math.max(run, 0.03) * 45);
    }
  }
});

test('수인분당선은 서울숲과 압구정로데오 사이에서 한강 밑으로 지나간다', () => {
  const { path } = network.routes.find((route) => route.line === 'bundang')!;
  const between = path.slice(station('bundang', '서울숲').at, station('bundang', '압구정로데오').at);
  expect(Math.min(...between.map((point) => point[2]))).toBeLessThan(-10);
});

test('승강장 층수가 깊은 역은 깊게 추정한다', () => {
  // 지하 7층 승강장
  expect(stationDepth(station('airport', '서울역'))).toBeGreaterThan(35);
  // 지하 2층 승강장
  expect(stationDepth(station('3', '대화'))).toBeLessThan(20);
});

test('선로를 함께 쓰는 4호선과 수인분당선은 겹치지 않고 나란히 그린다', () => {
  const routeOf = (line: string) => network.routes.find((route) => route.line === line && !route.branch)!;
  for (const name of ['정왕', '안산', '초지', '고잔']) {
    const [x, y] = routeOf('bundang').path[station('bundang', name).at];
    const gap = Math.min(...routeOf('4').path.map((point) => Math.hypot(point[0] - x, point[1] - y)));
    expect(gap, name).toBeGreaterThan(0.1);
    expect(gap, name).toBeLessThan(0.18);
  }
});

test('청량리~회기에서 1호선, 경의중앙선, 경춘선이 서로 겹치지 않는다', () => {
  const pathOf = (line: string) => network.routes.find((route) => route.line === line && !route.branch)!.path;
  const shared = pathOf('gyeongchun').slice(0, station('gyeongchun', '회기').at);
  for (const line of ['1', 'gyeongui']) {
    for (const [x, y, height] of shared) {
      const clash = pathOf(line).some((point) => Math.hypot(point[0] - x, point[1] - y) < 0.08 && Math.abs(point[2] - height) < 3);
      expect(clash, line).toBe(false);
    }
  }
});

test('추정한 깊이는 어림수로 적는다', () => {
  expect(depthLabel({ name: '', en: '', at: 0, rail: 0, ground: 22.4, above: false, guess: true })).toBe('지하 약 20m');
});

test('안내문은 실측과 추정을 나눠 밝힌다', () => {
  expect(describeLine('3')[1]).toBe('높이는 실측 34개, 추정 10개. 실측 최고 깊이는 오금 35m.');
  expect(describeLine('ui')[1]).toBe('높이는 승강장 층수와 지형으로 추정했습니다.');
  expect(describeLine('1')[0]).toBe('인천~의정부, 구로~수원 구간. 역 66개, 지하 10개, 지상 56개.');
  expect(describeLine('gyeongchun')[0]).toBe('청량리~평내호평 구간. 역 12개, 모두 지상역.');
  expect(describeLine('5')).toEqual(['방화~하남검단산, 마천지선. 역 56개, 모두 지하역.', '가장 깊은 역은 신금호, 땅에서 레일까지 43m.']);
});
