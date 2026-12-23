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
    // Added cut-outs come straight from an atlas and are shown without enhancement.
    if (providers.get(row.index) === 'original') {
      const { atlas, tile } = data.frames[row.index];
      expect(row).toMatchObject({ originPath: `pages/runway-walk/media/angles/${data.atlases[atlas]}`, originTile: tile });
    } else expect(row.originPath).toContain('-original.webp');
    const bytes = readFileSync(new URL(row.file, root));
    expect(createHash('sha256').update(bytes).digest('hex'), row.file).toBe(row.sha256);
    expect(bytes.subarray(8, 12).toString()).toBe('WEBP');
  }
});

test('no outfit switches between enhanced and original photographs while it is shown', () => {
  const originals = new Set(enhanced.frames.filter(row => row.provider === 'original').map(row => row.index));
  for (const [yaw, cuts] of Object.entries(schedule.directions as Record<string, (number | number[])[]>))
    for (const cut of cuts) {
      const photos = typeof cut === 'number' ? [cut, cut + 1, cut + 2] : cut;
      expect(new Set(photos.map(index => originals.has(index))).size, `${yaw}: ${photos}`).toBe(1);
    }
});
