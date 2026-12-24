import { test, expect, vi } from 'vitest';
import manifest from './assets/quality/manifest.json';
import schedule from './reference-schedule.json';
import { directionPhotos } from './direction-photos';
import { packOrder } from './photo-packs';
const comparison = vi.hoisted(() => ({ change: undefined as undefined | ((version: 'original' | 'enhanced') => Promise<void>), play: undefined as undefined | ((value: boolean) => void) }));
vi.mock('./comparison-controls', () => ({ comparisonControls: (change: typeof comparison.change, _playing: boolean, play: typeof comparison.play) => {
  comparison.change = change; comparison.play = play;
  return { pending() {}, selected() {}, progress() {}, failed() {}, playback() {} };
} }));

test('playback starts with the opening direction, streams the rest and survives turns and comparisons', async () => {
  const handlers = new Map<string, (event: any) => void>();
  const nodes = new Map<string, any>();
  const context = { setTransform() {}, clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, drawImage: vi.fn() };
  const node = (id: string): any => {
    if (!nodes.has(id)) nodes.set(id, { dataset: {}, style: { setProperty() {} }, hidden: false, attributes: {} as Record<string, string>,
      clientWidth: 400, clientHeight: 800, setPointerCapture() {},
      setAttribute(name: string, value: string) { this.attributes[name] = value; }, getContext: () => context, addEventListener: (name: string, callback: any) => handlers.set(`${id}:${name}`, callback) });
    return nodes.get(id);
  };
  let nextFrame: ((time: number) => void) | undefined;
  const requests: string[] = [];
  const order = packOrder(manifest.frames.map(row => row.index), schedule.directions).map(index => ({ index }));
  const packs = Array.from({ length: Math.ceil(order.length / 32) }, (_, i) => {
    const rows = order.slice(i * 32, i * 32 + 32);
    return { url: `/assets/runway-test-${i}.bin`, length: rows.length,
      entries: rows.map((row, offset) => ({ index: row.index, offset, length: 1 })) };
  });
  const originals = packs.map(pack => ({ ...pack, url: pack.url.replace('runway-test', 'runway-original') }));
  vi.stubGlobal('__RUNWAY_PHOTO_PACKS__', { webp: packs, avif: packs.map(pack => ({ ...pack, mime: 'image/avif' })), original: originals });
  const body = { dataset: { booting: 'true' } };
  vi.stubGlobal('document', { body, hidden: false, querySelector: node, getElementById: (id: string) => node(`#${id}`), addEventListener() {} });
  vi.stubGlobal('window', { addEventListener() {}, setTimeout });
  vi.stubGlobal('location', { search: '', reload() {} });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => { nextFrame = callback; });
  const opening = new Set(directionPhotos(0));
  const openingPacks = packs.filter(pack => pack.entries.some(row => opening.has(row.index))).map(pack => pack.url);
  let release!: () => void;
  const background = new Promise<void>(resolve => { release = resolve; });
  vi.stubGlobal('fetch', async (url: string) => { requests.push(url); if (!openingPacks.includes(url)) await background; return { ok: true, blob: async () => new Blob([new Uint8Array([...packs, ...originals].find(pack => pack.url === url)!.length)]) }; });
  vi.stubGlobal('createImageBitmap', async () => ({ width: 640, height: 960, close() {} }));
  async function until(check: () => boolean) {
    for (let i = 0; i < 200; i++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('Playback did not become ready');
  }
  try {
    await import('./angle');
    expect(body.dataset.booting).toBe('true');
    await until(() => body.dataset.booting === 'false');
    // Every other download is still pending, so only the opening packs mattered.
    expect(openingPacks.length).toBeLessThan(packs.length / 10);
    expect(requests.slice(0, openingPacks.length).sort()).toEqual([...openingPacks].sort());
    expect(requests.every(url => url.startsWith('/assets/runway-test-') && url.endsWith('.bin'))).toBe(true);
    const canvas = node('#person'), surface = node('#surface');
    expect(surface.attributes['aria-busy']).toBe('false');
    expect(canvas.dataset.quality).toBe('enhanced');
    expect(canvas.dataset.imageFormat).toBe('avif');
    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(960);
    let time = 100;
    nextFrame!(time);
    for (let i = 0; i < 90; i++) {
      time += 41; nextFrame!(time);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(Number(canvas.dataset.clock)).toBeGreaterThan(80);
    expect(canvas.dataset.decodeWaits).toBeUndefined();
    // A direction that is still downloading never interrupts the current walk.
    const wheel = (deltaX: number, deltaY: number, timeStamp: number) => handlers.get('#surface:wheel')!({ deltaX, deltaY, deltaMode: 0, timeStamp, preventDefault() {} });
    wheel(0, 500, 0);
    expect(surface.attributes['aria-valuenow']).toBe('60');
    expect(surface.attributes['aria-busy']).toBe('true');
    const waitingClock = Number(canvas.dataset.clock);
    for (let i = 0; i < 12; i++) { time += 41; nextFrame!(time); await new Promise(resolve => setTimeout(resolve, 0)); }
    expect(Number(canvas.dataset.clock)).toBeGreaterThan(waitingClock + 8);
    expect(node('#direction').value).toBe('0°');
    release();
    await until(() => node('#direction').value === '+60°');
    expect(surface.attributes['aria-busy']).toBe('false');
    await until(() => requests.length === packs.length);
    expect(new Set(requests).size).toBe(packs.length);
    // Swiping up on a touch screen turns the same way as scrolling down.
    wheel(0, -500, 1000);
    await until(() => node('#direction').value === '0°');
    const touch = (type: string, clientX: number, clientY: number) => handlers.get(`#surface:${type}`)!({ pointerId: 1, isPrimary: true, pointerType: 'touch', clientX, clientY });
    touch('pointerdown', 200, 500); touch('pointermove', 203, 440); touch('pointerup', 203, 440);
    expect(Number(surface.attributes['aria-valuenow'])).toBeGreaterThan(0);
    handlers.get('#surface:keydown')!({ key: 'Home', preventDefault() {} });
    await until(() => node('#direction').value === '0°' && canvas.dataset.directionLoading === 'false');
    for (let i = 0; i < 18; i++) {
      handlers.get('#surface:keydown')!({ key: 'ArrowRight', preventDefault() {} });
      await until(() => canvas.dataset.requestedYaw === String((i + 1) * 5) && canvas.dataset.directionLoading === 'false');
    }
    expect(canvas.dataset.requestedYaw).toBe('90');
    for (let i = 0; i < 36; i++) {
      handlers.get('#surface:keydown')!({ key: 'ArrowLeft', preventDefault() {} });
      await until(() => canvas.dataset.requestedYaw === String(85 - i * 5) && canvas.dataset.directionLoading === 'false');
    }
    expect(canvas.dataset.requestedYaw).toBe('-90');
    expect(requests).toHaveLength(packs.length);
    expect(context.drawImage).toHaveBeenCalled();
    comparison.play!(false);
    const snapshot = { frame: canvas.dataset.frameIndex, clock: canvas.dataset.clock, transform: canvas.dataset.photoTransform };
    await comparison.change!('original');
    expect(canvas.dataset.quality).toBe('original');
    expect(canvas.dataset.qualityProvider).toBe('original');
    expect({ frame: canvas.dataset.frameIndex, clock: canvas.dataset.clock, transform: canvas.dataset.photoTransform }).toEqual(snapshot);
    const comparedRequests = requests.length;
    expect(comparedRequests).toBeGreaterThan(packs.length);
    expect(comparedRequests).toBeLessThan(packs.length + originals.length);
    await comparison.change!('enhanced');
    expect(canvas.dataset.quality).toBe('enhanced');
    expect({ frame: canvas.dataset.frameIndex, clock: canvas.dataset.clock, transform: canvas.dataset.photoTransform }).toEqual(snapshot);
    expect(requests).toHaveLength(comparedRequests);
    // A cancelled original request cannot install its pixels after the latest choice.
    await Promise.all([comparison.change!('original'), comparison.change!('enhanced')]);
    expect(canvas.dataset.quality).toBe('enhanced');
  } finally { release(); vi.unstubAllGlobals(); vi.resetModules(); }
}, 30000);
