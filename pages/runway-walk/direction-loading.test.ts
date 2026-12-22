import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import manifest from './assets/quality/manifest.json';
import schedule from './reference-schedule.json';
import { directionPhotos } from './direction-photos';
import { packOrder, type PhotoPack } from './photo-packs';

const order = packOrder(manifest.frames.map(row => row.index), schedule.directions);
const packs: PhotoPack[] = Array.from({ length: Math.ceil(order.length / 32) }, (_, i) => {
  const rows = order.slice(i * 32, i * 32 + 32);
  return { url: `/pack-${i}`, length: rows.length, entries: rows.map((index, offset) => ({ index, offset, length: 1 })) };
});
const needed = (yaw: number) => { const photos = new Set(directionPhotos(yaw)); return packs.filter(pack => pack.entries.some(row => photos.has(row.index))).map(pack => pack.url); };
let requests: string[], offline: Set<string>;

beforeEach(() => {
  requests = []; offline = new Set();
  vi.stubGlobal('__RUNWAY_PHOTO_PACKS__', { webp: packs, avif: packs, original: packs });
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  vi.stubGlobal('window', { setTimeout: (callback: () => void) => setTimeout(callback, 0) });
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    if (offline.has(url)) throw new Error('offline');
    return { ok: true, blob: async () => new Blob([new Uint8Array(packs.find(pack => pack.url === url)!.length)]) };
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
async function library() {
  const { qualityLibrary } = await import('./quality-library');
  const photos = qualityLibrary(() => {});
  await photos.open();
  return photos;
}

test('the background fill begins next to the direction being watched', async () => {
  const photos = await library();
  await photos.preloadDirection(60, () => true);
  expect(new Set(requests)).toEqual(new Set(needed(60)));
  const before = requests.length;
  await photos.preloadRest(() => 60);
  const nearby = new Set([50, 55, 60, 65, 70].flatMap(needed));
  expect(requests.slice(before, before + 3).every(url => nearby.has(url))).toBe(true);
  expect(new Set(requests).size).toBe(packs.length);
  expect(requests).toHaveLength(packs.length);
});

test('one failed background pack neither stops the others nor blocks a later turn', async () => {
  const photos = await library();
  const broken = needed(-80).find(url => !needed(0).includes(url))!;
  offline.add(broken);
  await photos.preloadDirection(0, () => true);
  await photos.preloadRest(() => 0);
  expect(new Set(requests).size).toBe(packs.length);
  await expect(photos.preloadDirection(-80, () => true)).rejects.toThrow('offline');
  offline.clear();
  await photos.preloadDirection(-80, () => true);
  const { loaded, total } = photos.statsFor(directionPhotos(-80));
  expect(loaded).toBe(total);
});
