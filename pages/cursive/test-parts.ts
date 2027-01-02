import { inject, test } from 'vitest';

declare module 'vitest' {
  interface ProvidedContext { testPart: { index: number; count: number } }
}

/** vitest.config.ts runs the slow files once per part, side by side. Together
 * the parts cover every frame and test; any other file is a single part. */
const { index, count } = inject('testPart') ?? { index: 0, count: 1 };

/** Whether this part checks item `i`. Later frames hold more ink and take
 * longer, so parts alternate instead of each taking one stretch. */
export const inPart = (i: number, part = index, parts = count) => i % parts === part;

/** The same for checks that compare a frame with the one before it: parts
 * alternate in runs, and only the start of a run draws an extra frame. */
export const inPartRun = (i: number, part = index, parts = count) => inPart(Math.floor(i / 30), part, parts);

let registered = 0;
/** A test that is not split itself: it runs whole, in exactly one part. */
export function partTest(name: string, run: () => void, timeout?: number) {
  if (inPart(registered++)) test(name, run, timeout);
}
