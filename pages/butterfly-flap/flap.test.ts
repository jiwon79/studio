import { expect, test } from 'vitest';
import { bodyLift, stroke } from './flap';

const samples = Array.from({ length: 200 }, (_, index) => index / 200);

test('the beat closes without a jump and stays in range', () => {
  expect(stroke(1)).toBeCloseTo(stroke(0), 10);
  expect(stroke(0)).toBeCloseTo(1, 10);
  for (const phase of samples) {
    expect(Math.abs(stroke(phase))).toBeLessThanOrEqual(1);
    expect(Math.abs(stroke(phase + 1 / 200) - stroke(phase))).toBeLessThan(.05);
  }
});

test('the body moves against the wings', () => {
  const together = samples.reduce((sum, phase) => sum + stroke(phase) * bodyLift(phase), 0);
  expect(together).toBeLessThan(0);
});
