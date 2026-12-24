import { test, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import original from './assets/quality-original/manifest.json';
import enhanced from './assets/quality/manifest.json';
import data from './angles.json';
import schedule from './reference-schedule.json';

test('pre-enhancement comparison has every selected original and intact source provenance', () => {
  expect(original.assetVersion).toBe(enhanced.assetVersion);
  expect(original.frames.map(row => row.index)).toEqual(enhanced.frames.map(row => row.index));
  const root = new URL('./assets/quality-original/', import.meta.url);
  expect(readdirSync(root).filter(file => file.endsWith('.webp')).sort()).toEqual(original.frames.map(row => row.file).sort());
  const providers = new Map(enhanced.frames.map(row => [row.index, row.provider]));
  for (const row of original.frames) {
    expect(row.originRef).toBe('c8d352ef');
    // Added cut-outs come straight from an atlas; the shown version is only sharpened.
    if (providers.get(row.index) === 'sharpened') {
      const { atlas, tile } = data.frames[row.index];
      expect(row).toMatchObject({ originPath: `pages/runway-walk/media/angles/${data.atlases[atlas]}`, originTile: tile });
    } else expect(row.originPath).toContain('-original.webp');
    const bytes = readFileSync(new URL(row.file, root));
    expect(createHash('sha256').update(bytes).digest('hex'), row.file).toBe(row.sha256);
    expect(bytes.subarray(8, 12).toString()).toBe('WEBP');
  }
});

test('no outfit switches between generated and sharpened photographs while it is shown', () => {
  const sharpened = new Set(enhanced.frames.filter(row => row.provider === 'sharpened').map(row => row.index));
  for (const [yaw, cuts] of Object.entries(schedule.directions as Record<string, (number | number[])[]>))
    for (const cut of cuts) {
      const photos = typeof cut === 'number' ? [cut, cut + 1, cut + 2] : cut;
      expect(new Set(photos.map(index => sharpened.has(index))).size, `${yaw}: ${photos}`).toBe(1);
    }
});

test('every photograph shown by default is an enhanced version of its original', () => {
  const generated = ['built-in-gpt', 'higgsfield'], before = new Map(original.frames.map(row => [row.index, row.sha256]));
  expect(enhanced.frames.filter(row => row.provider === 'sharpened')).toHaveLength(25);
  for (const row of enhanced.frames) {
    expect([...generated, 'sharpened']).toContain(row.provider);
    expect(row.sha256, row.file).not.toBe(before.get(row.index));
  }
});
