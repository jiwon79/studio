import { test, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import optimized from './assets/quality-avif/manifest.json';
import fallback from './assets/quality-fallback/manifest.json';
import final from './assets/quality/manifest.json';

test.each([
  { folder: 'quality-avif', library: optimized, type: '.avif', width: 640, height: 960, offset: 4, signature: 'ftypavif' },
  { folder: 'quality-fallback', library: fallback, type: '.webp', width: 320, height: 480, offset: 8, signature: 'WEBPVP8X' },
])('every photograph in $folder matches the final edit', ({ folder, library, type, width, height, offset, signature }) => {
  expect(library.assetVersion).toBe(final.assetVersion);
  expect([library.recipe.width, library.recipe.height]).toEqual([width, height]);
  expect(library.frames.map(row => row.index)).toEqual(final.frames.map(row => row.index));
  const sources = new Map(final.frames.map(row => [row.index, row.sha256]));
  const root = new URL(`./assets/${folder}/`, import.meta.url);
  expect(readdirSync(root).filter(file => file.endsWith(type)).sort()).toEqual(library.frames.map(row => row.file).sort());
  let total = 0;
  for (const row of library.frames) {
    expect(row.finalSha256).toBe(sources.get(row.index));
    const bytes = readFileSync(new URL(row.file, root));
    expect(createHash('sha256').update(bytes).digest('hex'), row.file).toBe(row.sha256);
    expect(bytes.subarray(offset, offset + 8).toString(), row.file).toBe(signature);
    expect(bytes.length).toBe(row.bytes);
    total += bytes.length;
  }
  expect(total).toBe(library.bytes);
});

test('lossy transparency stays within its bound', () => {
  expect(optimized.recipe.alphaQuality).toBe(80);
  expect(Math.max(...optimized.frames.map(row => row.alphaMaxError))).toBeLessThanOrEqual(32);
});
