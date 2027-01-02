import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { authoringAssets } from './authoring-assets';

const pages = resolve(__dirname, '../pages');

test('files left out of a deployment exist and are not requested by their page', () => {
  for (const file of authoringAssets) {
    expect(existsSync(resolve(pages, file)), file).toBe(true);
    const [page, ...rest] = file.split('/');
    const address = rest.join('/');
    const sources = readdirSync(resolve(pages, page), { recursive: true, encoding: 'utf8' })
      .filter(name => /\.(html|css|js|ts|webmanifest)$/.test(name) && !name.endsWith('.test.ts'));
    for (const source of sources) {
      // A bundled JSON import is compiled into the script, not requested.
      const text = readFileSync(resolve(pages, page, source), 'utf8')
        .split('\n').filter(line => !/^import .*\.json';$/.test(line.trim())).join('\n');
      expect(text.includes(address), `${page}/${source} requests ${address}`).toBe(false);
    }
  }
});

test('every social card capture stays out of the deployment', () => {
  const captures = readdirSync(pages, { recursive: true, encoding: 'utf8' })
    .filter(name => /\/assets\/og-artwork\.\w+$/.test(name));
  expect(captures.filter(name => !(authoringAssets as readonly string[]).includes(name))).toEqual([]);
});
