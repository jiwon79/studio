import { existsSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import data from './specimens.json';
import { hueOrder, mixOrder } from './sequence';

const { specimens } = data;
const ids = specimens.map(({ id }) => id).sort();

test('every specimen has exactly one photograph and a source record', () => {
  const folder = new URL('./assets/specimens/', import.meta.url);
  expect(existsSync(folder)).toBe(true);
  expect(readdirSync(folder).map(name => name.replace('.webp', '')).sort()).toEqual(ids);
  expect(new Set(ids).size).toBe(ids.length);
  for (const { record } of specimens) expect(record).toMatch(/^http:\/\/n2t\.net\/ark:\/65665\//);
});

test('both orders play every specimen once', () => {
  for (const order of [mixOrder(specimens), hueOrder(specimens)]) {
    expect(order.map(({ id }) => id).sort()).toEqual(ids);
  }
});

test('the mixed order rarely repeats a genus back to back', () => {
  const order = mixOrder(specimens);
  const repeats = order.filter((specimen, index) => index && specimen.name.split(' ')[0] === order[index - 1].name.split(' ')[0]);
  expect(repeats.length).toBeLessThan(order.length * .05);
});
