import { expect, test } from 'vitest';
import { MAX_SWING, START_TILT, Turn, wheelPixels, wrapDegrees } from './turn';

const settle = (turn: Turn, seconds = 4) => { for (let time = 0; time < seconds; time += 1 / 60) turn.step(1 / 60); };

test('scrolling down and swiping up turn the same way', () => {
  const scrolled = new Turn(), swiped = new Turn();
  scrolled.scroll(120); settle(scrolled);
  swiped.grab(); swiped.drag(0, -60, .1, 600); swiped.release(1); settle(swiped);
  expect(scrolled.tilt).toBeGreaterThan(START_TILT);
  expect(swiped.tilt).toBeGreaterThan(START_TILT);
});

test('tilt keeps going all the way round while the sideways turn is limited', () => {
  const turn = new Turn();
  turn.nudge(720, 500); settle(turn);
  expect(turn.tilt).toBeCloseTo(START_TILT + 720, 1);
  expect(turn.swing).toBeCloseTo(MAX_SWING, 1);
  turn.reset(); settle(turn);
  expect(wrapDegrees(turn.tilt)).toBeCloseTo(START_TILT, 1);
  expect(turn.swing).toBeCloseTo(0, 1);
});

test('a flick glides on, but a drag that stopped first does not', () => {
  const flick = new Turn(), stopped = new Turn();
  for (const turn of [flick, stopped]) { turn.grab(); for (let i = 0; i < 6; i++) turn.drag(0, -10, 1 / 60, 600); }
  flick.release(.01); stopped.release(.3);
  settle(flick); settle(stopped);
  expect(flick.tilt - stopped.tilt).toBeGreaterThan(20);
});

test('wheel units are normalised and capped', () => {
  expect(wheelPixels({ deltaY: 3, deltaMode: 1 }, 800)).toBe(48);
  expect(wheelPixels({ deltaY: 1, deltaMode: 2 }, 800)).toBe(240);
  expect(wrapDegrees(190)).toBe(-170);
});
