import { inject, test } from 'vitest';

declare module 'vitest' {
  interface ProvidedContext { testPart: { index: number; count: number } }
}

/** vitest.config.ts runs the slow files once per part, side by side. Together
 * the parts cover every frame and test; any other file is a single part. */
const { index, count } = inject('testPart') ?? { index: 0, count: 1 };

/** This part's share of `length` consecutive items, as [first, end). */
export function partRange(length: number, part = index, parts = count): [number, number] {
  return [Math.floor(length * part / parts), Math.floor(length * (part + 1) / parts)];
}

let registered = 0;
/** A test that is not split itself: it runs whole, in exactly one part. */
export function partTest(name: string, run: () => void, timeout?: number) {
  if (registered++ % count === index) test(name, run, timeout);
}
