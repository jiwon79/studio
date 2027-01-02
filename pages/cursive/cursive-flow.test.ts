import { expect, test } from 'vitest';
import { composeText, createGlyphResolver } from './lettering';
import { penGeometry, preparePen } from './pen-geometry';
import { createPenPlayback, strokeState } from './pen-playback';
import { catalog, font, foregroundIoU, raster, shaper } from './test-font';
import { auditPen, isLocalStemReturn, inkTravelPasses, measureInkTravel } from './test-pen-quality';
import { inPartRun, partTest } from './test-parts';

// These are the actual contextual forms exposed by the lowercase preset and
// its two-letter witnesses. An isolated letter is not a substitute for them.
const reviewed = [
  'a.init', 'a.isol', 'c.init', 'c.medi.cv02', 'c.fina.cv02', 'g.init',
  'h.medi.cv03', 'h.fina.cv03', 'j', 'j.fina', 'l.fina', 'q', 'q.init',
  'r.medi.cv03', 'r.fina.cv03', 's', 's.init', 't.medi.cv01', 't.fina.cv01',
  'u', 'u.init', 'u.fina', 'v', 'w.medi.cv02', 'w.fina.cv02', 'y.medi.cv01', 'z.fina.cv03',
];
const strokes = (name: string) => catalog.penPaths![catalog.glyphs.findIndex(glyph => glyph.name === name)];
const body = (name: string) => strokes(name).filter(stroke => !stroke.mark);

for (const name of reviewed) partTest(`reviewed cursive form keeps round, compact paths and 95% source ink: ${name}`, () => {
  const id = catalog.glyphs.findIndex(glyph => glyph.name === name), paths = strokes(name);
  expect(body(name)).toHaveLength(1);
  expect(paths.every(stroke => stroke.ordered && !stroke.retrace)).toBe(true);
  expect(paths.reduce((sum, stroke) => sum + stroke.widths!.length, 0)).toBeLessThanOrEqual(12);
  for (const stroke of body(name)) for (const point of preparePen(stroke).points) {
    expect(point.radius, 'needle cap or inflated crossing').toBeGreaterThan(38);
    expect(point.radius, 'needle cap or inflated crossing').toBeLessThan(50);
  }
  const [x0, y0, x1, y1] = catalog.glyphs[id].bounds!;
  const bounds = [x0 - 70, y0 - 70, x1 + 70, y1 + 70] as const;
  // Use the font's glyph outline, independently of the authored pen recipe.
  const actual = paths.map(stroke => `<path d="${penGeometry(preparePen(stroke))}"/>`).join('');
  expect(foregroundIoU(raster(actual, bounds), raster(`<path d="${font.glyphToPath(id)}"/>`, bounds))).toBeGreaterThanOrEqual(.95);
});

partTest('a closes the bowl, climbs the upright, then descends into its exit', () => {
  for (const name of ['a.init', 'a.isol']) {
    const points = preparePen(body(name)[0]).points;
    const low = points.findIndex(point => point.y < 90);
    const top = points.findIndex((point, i) => i > low && point.x > 390 && point.y > 420);
    const exit = points.findIndex(point => point.x > 500 && point.y < 100);
    expect(low, name).toBeGreaterThan(0);
    expect(top, name).toBeGreaterThan(low);
    expect(exit, name).toBeGreaterThan(top);
    expect(points[points.length - 1].y, name).toBeLessThan(100);
  }
});

partTest('h and l enter from the preceding letter before ascending the right side of their loop', () => {
  for (const name of ['h.medi.cv03', 'h.fina.cv03', 'l.fina']) {
    const points = preparePen(body(name)[0]).points;
    expect(points[0].y, name).toBeLessThan(80);
    const high = points.filter(point => point.y > 650);
    expect(high[0].x - high[high.length - 1].x, name).toBeGreaterThan(140);
  }
});

partTest('g, j, y and z descend to the bottom before returning up the left side of the lower loop', () => {
  for (const name of ['g.init', 'j', 'j.fina', 'y.medi.cv01', 'z.fina.cv03']) {
    const points = preparePen(body(name)[0]).points;
    const down = points.findIndex(point => point.y < -220);
    const bottom = points.findIndex(point => point.y < -420);
    const left = points.findIndex((point, i) => i > down && point.x < points[down].x - 120);
    expect(down, name).toBeGreaterThan(0);
    expect(bottom, name).toBeGreaterThan(down);
    expect(left, name).toBeGreaterThan(bottom);
    expect(points[points.length - 1].y, name).toBeGreaterThan(-100);
  }
});

partTest('q finishes at its descender before lifting to the next letter', () => {
  for (const name of ['q', 'q.init']) {
    const points = preparePen(body(name)[0]).points;
    expect(Math.min(...points.map(point => point.y)), name).toBeLessThan(-320);
    expect(points[points.length - 1].y, name).toBeLessThan(-340);
  }
});

partTest('both corrected t forms enter before ascending and defer one complete crossbar', () => {
  for (const name of ['t.medi.cv01', 't.fina.cv01']) {
    const points = preparePen(body(name)[0]).points, marks = strokes(name).filter(stroke => stroke.mark);
    expect(points[0].x, name).toBeLessThan(0);
    expect(points[0].y, name).toBeLessThan(80);
    expect(points.some(point => point.y > 680), name).toBe(true);
    expect(points[points.length - 1].y, name).toBeLessThan(100);
    expect(marks, name).toHaveLength(1);
    const bar = preparePen(marks[0]).points;
    expect(bar[bar.length - 1].x - bar[0].x, name).toBeGreaterThan(250);
    expect(bar.every((point, i) => !i || point.x >= bar[i - 1].x), name).toBe(true);
  }
});

partTest('smooth shoulders, bowls and exits share tangents instead of making a corner', () => {
  for (const name of ['h.medi.cv03', 'h.fina.cv03', 'r.medi.cv03', 'r.fina.cv03',
    's', 's.init', 'w.medi.cv02', 'w.fina.cv02']) {
    const stroke = body(name)[0];
    expect(auditPen([stroke], { turnDegrees: 1 }).filter(issue => !isLocalStemReturn(stroke, issue)), name).toEqual([]);
  }
});

for (const text of ['abcdefghijklmnopqrstuvwxyz', 'abcdefghijkl', 'mnopqrstu', 'vwxyz',
  'ab', 'bc', 'cd', 'gh', 'ij', 'kl', 'qr', 'st', 'uv', 'vw', 'xy', 'yz', 'lm',
]) partTest(`the cursive word body has no unintentional lift: ${text}`, () => {
  // Also exercise the whole alphabet without wrapping. Marks are the only
  // post-word lifts. q also deliberately ends its descender before lifting.
  const lettering = composeText(text, shaper, catalog, 20000), resolve = createGlyphResolver(catalog);
  const marks = shaper.shape(text).reduce((sum, glyph) => sum + resolve(glyph.id).marks.length, 0);
  const pens = lettering.strokes.slice(0, lettering.strokes.length - marks).map(preparePen);
  let lifts = 0;
  for (let i = 1; i < pens.length; i++) {
    const before = pens[i - 1].points, a = before[before.length - 1], b = pens[i].points[0];
    const gap = Math.hypot(a.x - b.x, a.y - b.y);
    if (gap > 1) {
      lifts++;
      expect(a.y - b.y, `q descender lift at stroke ${i}`).toBeGreaterThan(300);
    } else expect(gap, `stroke ${i}`).toBeLessThan(.01);
  }
  expect(lifts).toBe((text.match(/q(?=[a-z])/g) ?? []).length);
});

partTest('r and u do not spend the animation revisiting completed ink', () => {
  for (const name of ['r.medi.cv03', 'r.fina.cv03', 'u', 'u.init', 'u.fina']) {
    const id = catalog.glyphs.findIndex(glyph => glyph.name === name), pen = preparePen(body(name)[0]);
    const [x0, y0, x1, y1] = catalog.glyphs[id].bounds!;
    const bounds = [x0 - 60, y0 - 60, x1 + 60, y1 + 60] as const;
    let previous = raster('', bounds, .2), pause = 0, longest = 0;
    for (let frame = 1; frame <= 240; frame++) {
      const current = raster(`<path d="${penGeometry(pen, pen.length * frame / 240)}"/>`, bounds, .2);
      let added = 0;
      for (let i = 3; i < current.length; i += 4) if (current[i] > 192 && previous[i] < 64) added++;
      pause = added ? 0 : pause + 1; longest = Math.max(longest, pause); previous = current;
    }
    // Short straight-stem returns are legitimate; a trip around an already
    // complete glyph is not. This measures visible output, not retrace flags.
    expect(longest, name).toBeLessThan(40);
  }
});

for (const text of ['abcdefghijklmnopqrstuvwxyz', 'bc', 'gh', 'ij', 'qr', 'st', 'uv', 'vw', 'xy', 'yz']) {
  test(`corrected connections retain ink throughout every playback frame: ${text}`, () => {
    const lettering = composeText(text, shaper, catalog), pens = lettering.strokes.map(preparePen);
    const playback = createPenPlayback(pens), frames = Math.ceil(playback.duration * 60), scale = .1;
    const full = pens.map(pen => `<path d="${penGeometry(pen)}"/>`);
    const at = (frame: number) => {
      const states = playback.strokes.map(stroke => strokeState(stroke, playback.duration * frame / frames));
      const body = pens.map((pen, i) => states[i].written >= pen.length ? full[i] :
        `<path d="${penGeometry(pen, states[i].written, states[i].pressure)}"/>`).join('');
      return { ink: raster(body, lettering.bounds, scale), written: states.reduce((sum, state) => sum + state.written, 0) };
    };
    // Every step compares a frame with the one before it.
    let before: ReturnType<typeof at> | undefined;
    for (let frame = 1; frame <= frames; frame++) {
      if (!inPartRun(frame)) { before = undefined; continue; }
      const { ink: previous, written: from } = before ?? (frame > 1 ? at(frame - 1) : { ink: raster('', lettering.bounds, scale), written: 0 });
      const after = at(frame), { ink: current, written: to } = after;
      expect(inkTravelPasses(measureInkTravel(previous, current, lettering.bounds, scale, pens, from, to)), `frame ${frame}`).toBe(true);
      let erased = 0, written = 0;
      for (let i = 3; i < current.length; i += 4) { erased += Math.max(0, previous[i] - current[i]); written += previous[i]; }
      expect(erased / Math.max(1, written), `frame ${frame}`).toBeLessThan(.002);
      before = after;
    }
    // Set only in the part that checked the last frame.
    if (before) expect(foregroundIoU(before.ink, raster(lettering.outlines.map(d => `<path d="${d}"/>`).join(''), lettering.bounds, scale))).toBeGreaterThanOrEqual(.95);
  });
}
