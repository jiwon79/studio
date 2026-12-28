import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const pageUrl = 'https://studio.jiiwon.com/window-lemons/';
const meta = (name: string) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)">`))?.[1];

test('social crawlers can read matching titles, descriptions and image URLs', () => {
  expect(html).toContain(`<link rel="canonical" href="${pageUrl}">`);
  expect(meta('og:url')).toBe(pageUrl);
  expect(meta('og:title')).toBe('Window Lemons');
  expect(meta('og:image')).toBe(`${pageUrl}assets/og-image.png`);
  expect(meta('twitter:card')).toBe('summary_large_image');
  for (const field of ['title', 'description', 'image', 'image:alt']) {
    expect(meta(`og:${field}`)).toBeTruthy();
    expect(meta(`twitter:${field}`)).toBe(meta(`og:${field}`));
  }
});

test('the page and its share text are in English', () => {
  expect(html).not.toMatch(/[ㄱ-ㅎ가-힣]/);
});

test('the share image is a 1200 by 630 PNG', () => {
  const image = readFileSync(new URL('./assets/og-image.png', import.meta.url));
  expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(image.length).toBeLessThan(5_000_000);
});
