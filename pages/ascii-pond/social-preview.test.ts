import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const pageUrl = 'https://studio.jiiwon.com/ascii-pond/';
const meta = (name: string) => {
  const found = [...html.matchAll(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`, 'g'))];
  expect(found, `one ${name} tag`).toHaveLength(1);
  return found[0][1];
};

test('link previews get a matching title, description and image', () => {
  expect(html).toContain(`<link rel="canonical" href="${pageUrl}"`);
  expect(meta('og:url')).toBe(pageUrl);
  expect(meta('og:title')).toBe('ASCII Pond');
  expect(meta('og:image')).toBe(`${pageUrl}assets/og-image.png`);
  expect(meta('og:image:type')).toBe('image/png');
  expect([meta('og:image:width'), meta('og:image:height')]).toEqual(['1200', '630']);
  expect(meta('twitter:card')).toBe('summary_large_image');
  for (const field of ['title', 'description', 'image', 'image:alt']) {
    expect(meta(`og:${field}`)).toBeTruthy();
    expect(meta(`twitter:${field}`)).toBe(meta(`og:${field}`));
  }
});

test('the page, its panel and its share text are in English', () => {
  expect(html).toContain('<html lang="en">');
  expect(meta('description')).toBe(meta('og:description'));
  for (const file of ['index.html', 'script.ts', 'process.ts', 'editor.ts']) {
    expect(readFileSync(new URL(`./${file}`, import.meta.url), 'utf8'), file).not.toMatch(/[ㄱ-ㅎ가-힣]/);
  }
});

test('the share image is a 1200 by 630 PNG', () => {
  const image = readFileSync(new URL('./assets/og-image.png', import.meta.url));
  expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(image.length).toBeLessThan(2_000_000);
});
