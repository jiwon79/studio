import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const pageUrl = 'https://studio.jiiwon.com/runway-walk/';

// The shared address is index.html, but it sends visitors on to angle.html, so
// the address people copy from the browser needs the same card.
test.each(['index.html', 'angle.html'])('%s gives link previews a matching title, description and image', file => {
  const html = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
  const meta = (name: string) => {
    const found = [...html.matchAll(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`, 'g'))];
    expect(found, `one ${name} tag`).toHaveLength(1);
    return found[0][1];
  };
  expect(html).toContain(`<link rel="canonical" href="${pageUrl}"`);
  expect(meta('og:url')).toBe(pageUrl);
  expect(meta('og:title')).toBe('Runway Walk');
  expect(meta('og:description')).toBe(meta('description'));
  expect(meta('og:image')).toBe(`${pageUrl}assets/og-image.png`);
  expect(meta('og:image:type')).toBe('image/png');
  expect([meta('og:image:width'), meta('og:image:height')]).toEqual(['1200', '630']);
  expect(meta('twitter:card')).toBe('summary_large_image');
  for (const field of ['title', 'description', 'image', 'image:alt']) {
    expect(meta(`og:${field}`)).toBeTruthy();
    expect(meta(`twitter:${field}`)).toBe(meta(`og:${field}`));
  }
});

test('the share image is a 1200 by 630 PNG', () => {
  const image = readFileSync(new URL('./assets/og-image.png', import.meta.url));
  expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(image.length).toBeLessThan(2_000_000);
});
