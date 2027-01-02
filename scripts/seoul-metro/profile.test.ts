import { expect, test } from 'vitest';
import { MODEL, solveProfile } from './profile.mjs';

type Point = { at: number; ground: number; kind: 'tunnel' | 'bridge' | 'ground'; river?: boolean; rail?: number; depth?: number; floor?: number };

const line = (kind: Point['kind'], count = 101): Point[] => Array.from({ length: count }, (_, index) => ({ at: index * 0.05, ground: 30, kind }));
const steepest = (points: Point[], heights: number[]) => Math.max(...points.slice(1).map((point, index) => Math.abs(heights[index + 1] - heights[index]) / (point.at - points[index].at)));

test('실측 역은 그대로 지난다', () => {
  const points = line('tunnel');
  points[20].rail = 4;
  points[70].rail = 12;
  const heights = solveProfile(points);
  expect(heights[20]).toBeCloseTo(4, 1);
  expect(heights[70]).toBeCloseTo(12, 1);
});

test('터널은 강바닥 아래로 지나고 경사 한계를 크게 넘지 않는다', () => {
  const points = line('tunnel');
  for (let index = 40; index < 60; index += 1) points[index].river = true;
  const heights = [...solveProfile(points)] as number[];
  expect(Math.max(...heights.slice(42, 58))).toBeLessThan(MODEL.riverBed + 1.5);
  expect(steepest(points, heights)).toBeLessThan(MODEL.grade * 1.25);
});

test('지상 구간은 땅을, 다리는 땅 위를 따라간다', () => {
  expect(solveProfile(line('ground'))[50]).toBeCloseTo(30 + MODEL.embankment, 1);
  expect(solveProfile(line('bridge'))[50]).toBeCloseTo(30 + MODEL.viaduct, 1);
});

test('승강장 층수로 얻은 깊이에 가깝게 내려간다', () => {
  const points = line('tunnel');
  for (const index of [20, 40, 60, 80]) Object.assign(points[index], { depth: 40, floor: 7 });
  const heights = solveProfile(points);
  expect(Math.abs(30 - heights[60] - 40)).toBeLessThan(3);
});
