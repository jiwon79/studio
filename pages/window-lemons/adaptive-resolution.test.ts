import { expect, test } from 'vitest';
import { AdaptiveResolution } from './adaptive-resolution';

function run(resolution: AdaptiveResolution, moving: boolean, seconds: number, frames: number) {
  let scale = resolution.select(moving);
  for (let i = 0; i < frames; i++) {
    resolution.record(seconds);
    scale = resolution.select(moving);
  }
  return scale;
}

test('slow frames lower the internal resolution, but never below half', () => {
  expect(run(new AdaptiveResolution(), true, 0.05, 400)).toBe(0.5);
  expect(run(new AdaptiveResolution(), false, 0.2, 400)).toBe(0.5);
});

test('fast frames climb back to full resolution', () => {
  expect(run(new AdaptiveResolution(), true, 0.008, 400)).toBe(1);
});

test('a still image tolerates slower frames than a moving one', () => {
  const resolution = new AdaptiveResolution();
  const moving = run(resolution, true, 0.025, 100);
  const still = run(resolution, false, 0.025, 200);
  expect(moving).toBeLessThan(0.62);
  expect(still).toBe(1);
  expect(resolution.select(true)).toBe(moving);
});

test('frames right after a change of mode are not measured', () => {
  const resolution = new AdaptiveResolution();
  resolution.select(true);
  for (let i = 0; i < 3; i++) resolution.record(1);
  expect(resolution.select(true)).toBe(0.62);
});
