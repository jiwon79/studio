import { expect, test } from 'vitest';
import type { PathPoint, Route } from './network';
import { createRail, follow, railHeading, railPoint, turn } from './tour';

const CENTER: PathPoint = [0, 0, 0];
const route = (path: PathPoint[], loop = false): Route => ({ line: '1', loop, path, stations: [] });
const circle = Array.from({ length: 201 }, (_, index): PathPoint => {
  const angle = (index / 200) * Math.PI * 2;
  return [Math.sin(angle) * 5, Math.cos(angle) * 5, 0];
});

test('양 끝에서는 노선의 첫 역과 마지막 역을 바라본다', () => {
  const rail = createRail(route([[0, 0, 0], [6, 0, 10], [6, 6, 20]]), CENTER);
  expect(railPoint(rail, 0)).toEqual([0, 0, 0]);
  expect(railPoint(rail, rail.length + 5)).toEqual([6, 6, 20]);
});

test('순환선은 한 바퀴를 넘어도 이어진다', () => {
  const rail = createRail(route(circle, true), CENTER);
  railPoint(rail, rail.length + 1).forEach((value, axis) => expect(value).toBeCloseTo(railPoint(rail, 1)[axis], 5));
});

test('동쪽으로 가는 노선의 방향은 시계 방향 90도다', () => {
  const rail = createRail(route([[0, 0, 0], [10, 0, 0]]), CENTER);
  expect(railHeading(rail, 5)).toBeCloseTo(Math.PI / 2, 5);
});

test('카메라는 시내가 있는 쪽으로 돈다', () => {
  const east: PathPoint[] = [[-5, 4, 0], [5, 4, 0]];
  expect(createRail(route(east), CENTER).inward).toBe(1);
  expect(createRail(route([...east].reverse()), CENTER).inward).toBe(-1);
  expect(createRail(route(circle, true), CENTER).inward).toBe(1);
});

test('각도는 가까운 쪽으로 돈다', () => {
  expect(turn(3, -3)).toBeCloseTo(Math.PI * 2 - 6, 5);
});

test('먼 곳으로 옮길 때는 물러났다가 목표 거리로 돌아온다', () => {
  const goal = { target: [20, 0, 0] as PathPoint, azimuth: 0, pitch: 0.4, distance: 6 };
  let view = { ...goal, target: CENTER };
  let farthest = 0;
  for (let step = 0; step < 600; step += 1) {
    view = follow(view, goal, 1 / 60);
    farthest = Math.max(farthest, view.distance);
  }
  expect(farthest).toBeGreaterThan(8);
  expect(view.distance).toBeCloseTo(6, 1);
  expect(view.target[0]).toBeCloseTo(20, 1);
});
