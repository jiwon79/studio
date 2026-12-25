import { readFileSync } from 'node:fs';
import * as hb from 'harfbuzzjs';
import { expect, test } from 'vitest';

const file = readFileSync(new URL('./assets/SilentLetters-Regular.ttf', import.meta.url));
const font = new hb.Font(new hb.Face(new hb.Blob(file)));

/** Shape a word with the shipped font and put its faded letters in brackets. */
function mark(word: string): string {
  const buffer = new hb.Buffer();
  buffer.addText(word);
  buffer.guessSegmentProperties();
  hb.shape(font, buffer);
  return buffer.getGlyphInfos()
    .map(({ codepoint, cluster }) => font.glyphName(codepoint).includes('.dim') ? `(${word[cluster]})` : word[cluster])
    .join('')
    .replace(/\)\(/g, '');
}

test.each([
  '(k)ni(gh)t', 'We(d)n(e)sday', 'que(ue)', '(p)syc(h)ology', 'recei(p)t', 'Wor(ce)ster',
  'throu(gh)', 'enough', 'si(g)n', 'signal', '(h)onest', 'hous(e)', 'recipe', '(D)jango', 'DJing',
])('the font fades only the silent letters: %s', expected => {
  expect(mark(expected.replace(/[()]/g, ''))).toBe(expected);
});

test('faded letters keep the width of the full ones', () => {
  const width = (text: string, features: hb.Feature[] = []) => {
    const buffer = new hb.Buffer();
    buffer.addText(text);
    buffer.guessSegmentProperties();
    hb.shape(font, buffer, features);
    return buffer.getGlyphPositions().reduce((sum, { xAdvance }) => sum + xAdvance, 0);
  };
  const plain = [new hb.Feature('calt', 0), new hb.Feature('rclt', 0)];
  expect(width('knight')).toBe(width('knight', plain));
});
