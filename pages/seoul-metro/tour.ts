import type { PathPoint, Route } from './network';

/** 카메라가 따라가는 길. 노선의 잔굽이는 지우고 큰 흐름만 남긴다. */
export type Rail = {
  length: number;
  loop: boolean;
  points: PathPoint[];
  step: number;
  /** 시내가 진행 방향의 오른쪽이면 1, 왼쪽이면 -1. 카메라가 늘 노선망 안쪽을 보게 한다. */
  inward: 1 | -1;
};

export type View = {
  /** 바라보는 점. 높이는 해발고도 m */
  target: PathPoint;
  /** 바라보는 방향. 북쪽이 0이고 시계 방향으로 커진다(라디안). */
  azimuth: number;
  /** 내려다보는 각도(라디안) */
  pitch: number;
  /** 바라보는 점까지의 거리 km */
  distance: number;
};

const STEP = 0.1; // km
const TAU = Math.PI * 2;

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
/** 두 각도의 차이를 -π~π로 맞춘다. */
export const turn = (from: number, to: number): number => ((((to - from + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

function resample(path: PathPoint[]): { points: PathPoint[]; length: number; step: number } {
  const lengths = [0];
  for (let index = 1; index < path.length; index += 1) {
    lengths.push(lengths[index - 1] + Math.hypot(path[index][0] - path[index - 1][0], path[index][1] - path[index - 1][1]));
  }
  const length = lengths[lengths.length - 1];
  const count = Math.max(2, Math.round(length / STEP));
  const points: PathPoint[] = [];
  let cursor = 0;
  for (let index = 0; index <= count; index += 1) {
    const at = (length * index) / count;
    while (cursor < path.length - 2 && lengths[cursor + 1] < at) cursor += 1;
    const t = (at - lengths[cursor]) / (lengths[cursor + 1] - lengths[cursor] || 1);
    points.push([0, 1, 2].map((axis) => mix(path[cursor][axis], path[cursor + 1][axis], t)) as PathPoint);
  }
  return { points, length, step: length / count };
}

/** 앞뒤 radius km를 평균한다. 끝에서는 범위를 대칭으로 줄여 양 끝 역을 벗어나지 않는다. */
function smooth(points: PathPoint[], radius: number, step: number, loop: boolean): PathPoint[] {
  const reach = Math.round(radius / step);
  const size = points.length - 1;
  return points.map((_, index) => {
    const half = loop ? reach : Math.min(reach, index, size - index);
    const sum = [0, 0, 0];
    for (let offset = -half; offset <= half; offset += 1) {
      const point = points[loop ? (index + offset + size) % size : index + offset];
      for (let axis = 0; axis < 3; axis += 1) sum[axis] += point[axis];
    }
    return sum.map((value) => value / (half * 2 + 1)) as PathPoint;
  });
}

export function createRail(route: Route, center: PathPoint): Rail {
  const { points, length, step } = resample(route.path);
  const loop = Boolean(route.loop);
  const rail: Rail = { length, loop, step, points: smooth(points, 0.7, step, loop), inward: 1 };
  let toward = 0;
  for (let at = 0; at < length; at += 0.5) {
    const [x, y] = railPoint(rail, at);
    const heading = railHeading(rail, at);
    toward += (center[0] - x) * Math.cos(heading) - (center[1] - y) * Math.sin(heading);
  }
  return { ...rail, inward: toward >= 0 ? 1 : -1 };
}

export function railPoint(rail: Rail, at: number): PathPoint {
  const size = rail.points.length - 1;
  const position = rail.loop ? (((at / rail.step) % size) + size) % size : clamp(at / rail.step, 0, size);
  const index = Math.min(size - 1, Math.floor(position));
  return [0, 1, 2].map((axis) => mix(rail.points[index][axis], rail.points[index + 1][axis], position - index)) as PathPoint;
}

/** 앞뒤 reach km를 이은 방향. 좁은 굽이에서 화면이 흔들리지 않게 넓게 잡는다. */
export function railHeading(rail: Rail, at: number, reach = 2.4): number {
  const span = Math.min(reach, rail.length / 3);
  const center = rail.loop ? at : clamp(at, span, rail.length - span);
  const a = railPoint(rail, center - span);
  const b = railPoint(rail, center + span);
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}

/** 목표 화면을 부드럽게 따라간다. 멀리 옮겨 갈 때는 잠깐 물러나 어디로 가는지 보여 준다. */
export function follow(view: View, goal: View, seconds: number): View {
  const ease = 1 - Math.exp(-seconds * 1.9);
  const gap = Math.hypot(goal.target[0] - view.target[0], goal.target[1] - view.target[1]);
  const distance = goal.distance + Math.max(0, gap - 1.5) * 0.75;
  return {
    target: view.target.map((value, axis) => mix(value, goal.target[axis], ease)) as PathPoint,
    azimuth: view.azimuth + turn(view.azimuth, goal.azimuth) * ease,
    pitch: mix(view.pitch, goal.pitch, ease),
    distance: Math.exp(mix(Math.log(view.distance), Math.log(distance), ease)),
  };
}
