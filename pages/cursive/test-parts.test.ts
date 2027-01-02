import { expect, test } from 'vitest';
import { partRange } from './test-parts';

test('parts cover every item exactly once, including lists shorter than the part count', () => {
  for (const parts of [1, 3, 8]) for (const length of [0, 1, 7, 8, 1012, 2234]) {
    const items: number[] = [];
    for (let part = 0; part < parts; part++) {
      const [first, end] = partRange(length, part, parts);
      for (let i = first; i < end; i++) items.push(i);
    }
    expect(items).toEqual(Array.from({ length }, (_, i) => i));
  }
});
