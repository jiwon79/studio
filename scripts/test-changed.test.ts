import { expect, test } from 'vitest';
import { filesToTrace, pathsReadBy } from './test-changed.mjs';

const reads = (file: string, source: string, path: string) => pathsReadBy(file, source).some(pattern => pattern.test(path));

test('a path written in a source file covers that file, or everything inside that folder', () => {
  const file = 'pages/demo/a.test.ts';
  expect(reads(file, `readFileSync(new URL('./index.html', import.meta.url))`, 'pages/demo/index.html')).toBe(true);
  expect(reads(file, `readFileSync(new URL('./index.html', import.meta.url))`, 'pages/other/index.html')).toBe(false);
  expect(reads(file, `readFileSync(new URL('./index.html', import.meta.url))`, 'pages/demo/index-html')).toBe(false);
  expect(reads(file, `readdirSync(new URL('./assets/quality/', import.meta.url))`, 'pages/demo/assets/quality/1.webp')).toBe(true);
  expect(reads(file, `readdirSync(new URL('./assets/quality/', import.meta.url))`, 'pages/demo/assets/quality-avif/1.avif')).toBe(false);
  expect(reads('scripts/a.test.ts', `resolve(__dirname, '../pages')`, 'pages/demo/script.ts')).toBe(true);
  expect(reads('scripts/b/a.test.ts', `const file = 'pages/demo/data.json'`, 'pages/demo/data.json')).toBe(true);
});

test('a name filled in at run time matches any one name', () => {
  const source = 'new URL(`./assets/${folder}/`, import.meta.url)';
  expect(reads('pages/demo/a.test.ts', source, 'pages/demo/assets/avif/1.avif')).toBe(true);
  expect(reads('pages/demo/a.test.ts', source, 'pages/demo/script.ts')).toBe(false);
});

test('tracing starts from changed sources and from whatever reads a changed file', () => {
  const readers = new Map([
    ['pages/demo/preview.test.ts', `'./assets/og-image.png'`],
    ['pages/other/preview.test.ts', `'./assets/og-image.png'`],
  ]);
  expect(filesToTrace(['pages/demo/assets/og-image.png'], readers)).toEqual(['pages/demo/preview.test.ts']);
  expect(filesToTrace(['pages/demo/motion.ts'], readers)).toEqual(['pages/demo/motion.ts']);
  expect(filesToTrace([], readers)).toEqual([]);
});

test('shared test settings and package changes run everything', () => {
  for (const file of ['package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'vitest.config.ts']) expect(filesToTrace([file], new Map())).toBe('all');
  expect(filesToTrace(['instagram-assistant/package.json'], new Map())).not.toBe('all');
});
