import { configDefaults, defineConfig } from 'vitest/config';

// These compare rendered pixels at every 60 fps frame. Each ran for up to four
// minutes on one core, so every part checks its own share (test-parts.ts).
const slow = ['cursive-flow', 'gradient-footprint', 'gradient-ink', 'gradient-ink-view', 'sentence-motion', 'word-parity']
  .map(name => `pages/cursive/${name}.test.ts`);
const PARTS = 6;
const exclude = [...configDefaults.exclude, '**/qa/**', '**/.qa/**'];

// Unit tests do not need the artwork server routes or asset-copy build plugins.
export default defineConfig({
  test: {
    environment: 'node',
    // Only catches hangs. On a busy machine the CPU-heavy tests take several
    // times longer than on an idle one.
    testTimeout: 120_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['{common,pages,scripts,docs}/**/*.{test,spec}.ts'],
          exclude: [...exclude, ...slow],
        },
      },
      ...Array.from({ length: PARTS }, (_, index) => ({
        extends: true as const,
        test: { name: `frames ${index + 1}/${PARTS}`, include: slow, exclude, provide: { testPart: { index, count: PARTS } } },
      })),
    ],
  },
});
