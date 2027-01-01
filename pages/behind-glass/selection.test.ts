import { test, expect } from 'vitest';
import { advanceMarks, cornerPath, drawMarks, emptyBox, frameAround, includePoint, type Box, type SelectionMarks } from './selection';

const outline: Box = { left: -40, top: -90, right: 40, bottom: 20 };
const fresh = (): SelectionMarks => ({ index: -1, shown: 0, box: null });
const run = (marks: SelectionMarks, index: number, box: Box | null, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) advanceMarks(marks, index, box, 1 / 60);
};

test('the outline holds every drawn joint with its thickness', () => {
  const box = emptyBox();
  includePoint(box, 10, -80, 15, 0);
  includePoint(box, -6, 12, 9, 23);
  expect(box).toEqual({ left: -15, top: -80, right: 25, bottom: 35 });
});
test('the frame leaves a gap and stays wide enough for a person seen edge-on', () => {
  expect(frameAround(outline)).toEqual({ left: -49, top: -99, right: 49, bottom: 29 });
  const narrow = frameAround({ left: -10, top: -90, right: 10, bottom: 20 });
  expect(narrow.right - narrow.left).toBe(62);
  expect(narrow.left + narrow.right).toBe(0);
});
test('only the four corners are drawn, never a full side', () => {
  const path = cornerPath({ left: 0, top: 0, right: 100, bottom: 200 }, 13);
  expect(path).toBe('M0 13V0H13M87 0H100V13M100 187V200H87M13 200H0V187');
});
test('marks close in on the selected person and rest on their frame', () => {
  const marks = fresh();
  advanceMarks(marks, 2, outline, 1 / 60);
  const first = drawMarks(marks, { x: 300, y: 400 })!;
  expect(first.opacity).toBeLessThan(.2);
  expect(Number(first.path.match(/^M([\d.]+)/)![1])).toBeLessThan(251);
  run(marks, 2, outline, .3);
  expect(drawMarks(marks, { x: 300, y: 400 })).toEqual({ path: cornerPath({ left: 251, top: 301, right: 349, bottom: 429 }), opacity: 1 });
});
test('marks follow a changing outline without jumping', () => {
  const marks = fresh();
  run(marks, 0, outline, .3);
  const before = marks.box!.right;
  advanceMarks(marks, 0, { ...outline, right: 60 }, 1 / 60);
  expect(marks.box!.right).toBeGreaterThan(before);
  expect(marks.box!.right).toBeLessThan(before + 20);
  run(marks, 0, { ...outline, right: 60 }, 1);
  expect(marks.box!.right).toBeCloseTo(69, 2);
});
test('letting go fades the marks on the same person, then removes them', () => {
  const marks = fresh();
  run(marks, 1, outline, .3);
  advanceMarks(marks, -1, null, 1 / 60);
  expect(marks.index).toBe(1);
  expect(drawMarks(marks, { x: 0, y: 0 })).not.toBeNull();
  run(marks, -1, null, .3);
  expect(marks).toEqual(fresh());
  expect(drawMarks(marks, { x: 0, y: 0 })).toBeNull();
});
test('choosing someone else starts over on that person', () => {
  const marks = fresh();
  run(marks, 1, outline, .3);
  advanceMarks(marks, 3, { left: -20, top: -60, right: 50, bottom: 10 }, 1 / 60);
  expect(marks.index).toBe(3);
  expect(marks.shown).toBeLessThan(.2);
  expect(marks.box).toEqual(frameAround({ left: -20, top: -60, right: 50, bottom: 10 }));
});
test('reduced motion shows and hides the marks at once', () => {
  const marks = fresh();
  advanceMarks(marks, 0, outline, 1 / 60, true);
  expect(marks.shown).toBe(1);
  advanceMarks(marks, -1, null, 1 / 60, true);
  expect(marks).toEqual(fresh());
});
