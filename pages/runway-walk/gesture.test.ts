import { expect, test } from 'vitest';
import { swipeAxis, WheelTurn, wheelDegrees } from './gesture';

const wheel = (deltaX: number, deltaY: number, deltaMode = 0, timeStamp = 0) => ({ deltaX, deltaY, deltaMode, timeStamp });

test('scrolling down turns right and a sideways trackpad swipe follows the fingers', () => {
  expect(wheelDegrees(wheel(0, 100), 800)).toBeCloseTo(12);
  expect(wheelDegrees(wheel(0, -100), 800)).toBeCloseTo(-12);
  expect(wheelDegrees(wheel(100, 10), 800)).toBeCloseTo(-12);
});
test('line and page wheels turn as far as an ordinary pixel wheel', () => {
  expect(wheelDegrees(wheel(0, 3, 1), 800)).toBeCloseTo(12, 0);
  expect(wheelDegrees(wheel(0, 1, 2), 100)).toBeCloseTo(12);
});
test('small trackpad deltas accumulate, and overscroll does not delay turning back', () => {
  const turn = new WheelTurn();
  let yaw = 0;
  for (let i = 0; i < 10; i++) yaw = turn.move(wheel(0, 10, 0, i * 16), 0, 800, -90, 90);
  expect(yaw).toBeCloseTo(12);
  for (let i = 10; i < 200; i++) yaw = turn.move(wheel(0, 100, 0, i * 16), 0, 800, -90, 90);
  expect(yaw).toBe(90);
  expect(turn.move(wheel(0, -100, 0, 200 * 16), 90, 800, -90, 90)).toBeCloseTo(78);
});
test('a new scroll starts from the direction chosen by another control', () => {
  const turn = new WheelTurn();
  turn.move(wheel(0, 100, 0, 0), 0, 800, -90, 90);
  expect(turn.move(wheel(0, 100, 0, 1000), -45, 800, -90, 90)).toBeCloseTo(-33);
});
test('a finger commits to its dominant axis only after a deliberate move', () => {
  expect(swipeAxis(4, 5)).toBeUndefined();
  expect(swipeAxis(12, 5)).toBe('x');
  expect(swipeAxis(-5, -14)).toBe('y');
});
