import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import { packOrder, type PhotoPack, type PhotoPackLibraries } from '../../pages/runway-walk/photo-packs';

export const PHOTOS_PER_PACK = 32;
type Frame = { index: number; file: string; sha256: string; finalSha256?: string };
type Manifest = { assetVersion: string; frames: Frame[] };

/** Emit alternate, content-addressed downloads. Only one format is fetched. */
export function runwayQualityPacks(root: string): Plugin {
  let emitted: { name: string; bytes: Buffer }[] = [];
  return {
    name: 'runway-quality-packs',
    async config(_config, environment) {
      if (environment.isPreview) return;
      const assets = resolve(root, 'pages/runway-walk/assets');
      const final: Manifest = JSON.parse(await readFile(resolve(assets, 'quality/manifest.json'), 'utf8'));
      const byIndex = new Map(final.frames.map(row => [row.index, row]));
      const schedule = JSON.parse(await readFile(resolve(root, 'pages/runway-walk/reference-schedule.json'), 'utf8'));
      const order = packOrder(final.frames.map(row => row.index), schedule.directions);
      emitted = [];
      const libraries: PhotoPackLibraries = { webp: [], avif: [] };
      for (const format of ['webp', 'avif'] as const) {
        const folder = resolve(assets, format === 'webp' ? 'quality-fallback' : 'quality-avif');
        const manifest: Manifest = JSON.parse(await readFile(resolve(folder, 'manifest.json'), 'utf8'));
        if (manifest.assetVersion !== final.assetVersion || manifest.frames.length !== final.frames.length
          || new Set(manifest.frames.map(row => row.index)).size !== byIndex.size
          || manifest.frames.some(row => row.finalSha256 !== byIndex.get(row.index)?.sha256)) {
          throw new Error(`Delivered ${format} photos do not match the final edit`);
        }
        const rows = new Map(manifest.frames.map(row => [row.index, row]));
        for (let start = 0; start < order.length; start += PHOTOS_PER_PACK) {
          const entries: PhotoPack['entries'] = [], chunks: Buffer[] = [];
          let length = 0;
          for (const row of order.slice(start, start + PHOTOS_PER_PACK).map(index => rows.get(index)!)) {
            const bytes = await readFile(resolve(folder, row.file));
            if (createHash('sha256').update(bytes).digest('hex') !== row.sha256) throw new Error(`Unexpected ${format} photo: ${row.index}`);
            entries.push({ index: row.index, offset: length, length: bytes.length });
            chunks.push(bytes); length += bytes.length;
          }
          const bytes = Buffer.concat(chunks), hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
          const prefix = format === 'webp' ? 'runway-photos' : 'runway-avif';
          const name = `${prefix}-${String(libraries[format].length).padStart(2, '0')}-${hash}.bin`;
          libraries[format].push({ url: `/assets/${name}`, length, mime: format === 'avif' ? 'image/avif' : 'image/webp', entries });
          emitted.push({ name, bytes });
        }
      }
      return { define: { __RUNWAY_PHOTO_PACKS__: JSON.stringify(libraries) } };
    },
    buildStart() {
      for (const asset of emitted) this.emitFile({ type: 'asset', fileName: `assets/${asset.name}`, source: asset.bytes });
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const asset = emitted.find(asset => request.url?.split('?')[0] === `/assets/${asset.name}`);
        if (!asset) { next(); return; }
        response.setHeader('Content-Type', 'application/octet-stream');
        response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        response.setHeader('Content-Length', asset.bytes.length);
        response.end(request.method === 'HEAD' ? undefined : asset.bytes);
      });
    },
  };
}
