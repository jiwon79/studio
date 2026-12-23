import { expect, test } from 'vitest';
import data from './angles.json';
import schedule from './reference-schedule.json';
import { blockHeld } from './review-policy';

const directions: Record<string, (number | number[])[]> = schedule.directions;
const cuts = (yaw: number) => directions[String(yaw)].map(cut => typeof cut === 'number' ? [cut, cut + 1, cut + 2] : cut);
const look = (index: number) => (data.frames[index] as { look?: string; clip: string }).look ?? data.frames[index].clip;

test('no scheduled cut shows a photograph held by the review list', () => {
  for (const yaw of Object.keys(directions).map(Number)) for (const cut of cuts(yaw)) {
    const first = data.frames[cut[0]], last = data.frames[cut[2]];
    expect(blockHeld(first.clip, first.sourceFrame, last.sourceFrame, yaw), `${yaw}° photo ${cut[0]}`).toBe(false);
  }
});

test('no view near the front swaps back and forth between two outfits', () => {
  for (const yaw of Object.keys(directions).map(Number).filter(value => Math.abs(value) <= 30)) {
    const looks = cuts(yaw).map(cut => look(cut[0]));
    looks.forEach((name, i) => expect(looks[(i + 2) % looks.length], `${yaw}° cut ${i}`).not.toBe(name));
  }
});

test('the opening front view keeps changing outfits instead of alternating between two', () => {
  const looks = cuts(0).map(cut => look(cut[0])), total = looks.length;
  const counts = new Map<string, number>();
  for (const name of looks) counts.set(name, (counts.get(name) ?? 0) + 1);
  expect(counts.size).toBeGreaterThanOrEqual(14);
  expect(Math.max(...counts.values()) / total).toBeLessThanOrEqual(.15);
  looks.forEach((name, i) => {
    expect(looks[(i + 1) % total]).not.toBe(name);
    expect(looks[(i + 2) % total]).not.toBe(name);
  });
  // The same order must not return every stride either.
  expect(new Set(looks.map((name, i) => `${name}>${looks[(i + 1) % total]}`)).size).toBeGreaterThanOrEqual(total * .8);
});
