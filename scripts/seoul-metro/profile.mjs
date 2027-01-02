// 레일 높이가 공개되지 않은 구간의 높이를 추정한다.
//
// 실측 역은 그대로 지나고, 나머지는 다음을 함께 만족하는 가장 매끄러운 선로를 찾는다.
// - 터널은 땅보다 충분히 낮고 강 밑에서는 강바닥보다 낮다.
// - 지상 구간은 땅을, 다리는 땅 위 일정한 높이를 따라간다.
// - 경사는 도시철도 한계인 35‰를 넘지 않는다.

export const MODEL = {
  /** 실측 지하역 깊이의 가운데값. 단서가 없는 지하역은 이 깊이 쪽으로 당긴다. */
  depth: 20,
  /** 터널 위에 남아야 하는 흙 두께 m와, 입구에서 그 두께에 이르는 거리 km */
  cover: 8,
  portal: 0.3,
  /** 땅 위로 놓는 높이 m */
  viaduct: 12,
  embankment: 1.5,
  /** 한강 다리의 레일 해발고도와, 강 밑 터널이 넘지 못하는 해발고도 m */
  riverBridge: 24,
  riverBed: -14,
  grade: 35, // m/km
  /** 갈아타는 두 선로 사이의 최소 높이 차 m */
  crossing: 7,
};

const WEIGHT = { anchor: 1e4, ground: 0.3, bridge: 0.06, tunnel: 0.003, station: 0.05, limit: 2, grade: 24, bend: 15, known: 0.3 };

/** 대각선 양쪽 두 칸까지만 값이 있는 대칭 방정식을 푼다(LDLᵀ). */
function solveBand(main, first, second, right) {
  const size = main.length;
  const d = new Float64Array(size);
  const l1 = new Float64Array(size);
  const l2 = new Float64Array(size);
  const y = new Float64Array(size);
  for (let i = 0; i < size; i += 1) {
    const a = i > 1 ? l2[i] * d[i - 2] : 0;
    const b = i > 0 ? l1[i] * d[i - 1] : 0;
    d[i] = main[i] - (i > 0 ? l1[i] * b : 0) - (i > 1 ? l2[i] * a : 0);
    y[i] = right[i] - (i > 0 ? l1[i] * y[i - 1] : 0) - (i > 1 ? l2[i] * y[i - 2] : 0);
    if (i + 1 < size) l1[i + 1] = (first[i] - (i > 0 ? l2[i + 1] * d[i - 1] * l1[i] : 0)) / d[i];
    if (i + 2 < size) l2[i + 2] = second[i] / d[i];
  }
  const x = new Float64Array(size);
  for (let i = size - 1; i >= 0; i -= 1) {
    x[i] = y[i] / d[i] - (i + 1 < size ? l1[i + 1] * x[i + 1] : 0) - (i + 2 < size ? l2[i + 2] * x[i + 2] : 0);
  }
  return x;
}

/**
 * points: 선로를 따라 늘어놓은 점. { at: km, ground, kind: 'tunnel'|'bridge'|'ground', river, rail?, depth? }
 *   rail은 실측 레일 높이, depth는 그 역에서 기대하는 깊이다. surveyed(깊이만 실측), floor(승강장 층수를 앎),
 *   crossing(다른 지하 노선을 피해 간다)이면 그 깊이를 더 믿는다.
 * 각 점의 레일 해발고도를 돌려준다.
 */
export function solveProfile(points, model = MODEL) {
  const size = points.length;
  const portals = points.filter((point, index) => index > 0 && (point.kind === 'tunnel') !== (points[index - 1].kind === 'tunnel')).map((point) => point.at);
  const targets = points.map((point) => {
    if (point.rail !== undefined) return [point.rail, WEIGHT.anchor];
    if (point.kind === 'ground') return [point.ground + model.embankment, WEIGHT.ground];
    if (point.kind === 'bridge') return [point.river ? Math.max(model.riverBridge, point.ground + model.viaduct) : point.ground + model.viaduct, WEIGHT.bridge];
    if (point.depth !== undefined) return [point.ground - point.depth, point.surveyed || point.floor || point.crossing ? WEIGHT.known : WEIGHT.station];
    return [point.ground - model.depth, WEIGHT.tunnel];
  });
  const ceilings = points.map((point) => {
    if (point.kind !== 'tunnel' || point.rail !== undefined) return Infinity;
    const portal = portals.reduce((near, at) => Math.min(near, Math.abs(at - point.at)), Infinity);
    const cover = model.cover * Math.min(1, portal / model.portal);
    return Math.min(point.ground - cover, point.river ? model.riverBed : Infinity);
  });

  let heights = Float64Array.from(targets, ([height]) => height);
  for (let round = 0; round < 60; round += 1) {
    const main = new Float64Array(size).fill(1e-6);
    const first = new Float64Array(size);
    const second = new Float64Array(size);
    const right = new Float64Array(size);
    for (let i = 0; i < size; i += 1) {
      const [target, weight] = targets[i];
      main[i] += weight;
      right[i] += weight * target;
      if (heights[i] > ceilings[i] - 0.01) {
        main[i] += WEIGHT.limit;
        right[i] += WEIGHT.limit * ceilings[i];
      }
      if (i > 0 && i < size - 1) {
        // 실측 역 바로 옆에서도 선로는 꺾이지 않는다.
        main[i - 1] += WEIGHT.bend; main[i] += 4 * WEIGHT.bend; main[i + 1] += WEIGHT.bend;
        first[i - 1] -= 2 * WEIGHT.bend; first[i] -= 2 * WEIGHT.bend;
        second[i - 1] += WEIGHT.bend;
      }
      if (i === 0) continue;
      const limit = model.grade * (points[i].at - points[i - 1].at);
      const climb = heights[i] - heights[i - 1];
      if (Math.abs(climb) <= limit) continue;
      const wanted = Math.sign(climb) * limit;
      main[i] += WEIGHT.grade; main[i - 1] += WEIGHT.grade; first[i - 1] -= WEIGHT.grade;
      right[i] += WEIGHT.grade * wanted; right[i - 1] -= WEIGHT.grade * wanted;
    }
    const next = solveBand(main, first, second, right);
    const moved = next.reduce((most, value, i) => Math.max(most, Math.abs(value - heights[i])), 0);
    heights = next;
    if (moved < 0.02) break;
  }
  return heights;
}
