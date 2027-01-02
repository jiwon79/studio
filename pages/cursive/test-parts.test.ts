import { expect, test } from 'vitest';
import { inPart, inPartRun } from './test-parts';

test('every item belongs to exactly one part', () => {
  for (const owns of [inPart, inPartRun]) for (const parts of [1, 3, 6]) for (let i = 0; i < 2234; i++) {
    const owners = Array.from({ length: parts }, (_, part) => part).filter(part => owns(i, part, parts));
    expect(owners, `item ${i} of ${parts} parts`).toHaveLength(1);
  }
});
