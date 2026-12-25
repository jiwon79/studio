import type { Specimen } from './sequence';

const PARALLEL = 4;

/** Downloads specimens in playing order and decodes them just before use.
 * Compressed photographs are kept; decoded ones belong to the renderer. */
export class Library {
  private blobs = new Map<string, Blob>();
  private queue: Specimen[] = [];
  private active = 0;
  private failures = 0;
  onProgress: () => void = () => {};
  onFailure: () => void = () => {};

  constructor(private urls: Record<string, string>) {}

  has(specimen: Specimen) { return this.blobs.has(specimen.id); }

  /** How many specimens at the start of `order` can already be shown. */
  readyCount(order: readonly Specimen[]) {
    const missing = order.findIndex(specimen => !this.has(specimen));
    return missing < 0 ? order.length : missing;
  }

  download(order: readonly Specimen[]) {
    this.failures = 0;
    this.queue = order.filter(specimen => !this.has(specimen));
    while (this.active < PARALLEL && this.queue.length) void this.work();
  }

  private async work() {
    this.active++;
    try {
      for (let next = this.queue.shift(); next; next = this.queue.shift()) {
        if (this.has(next)) continue;
        try {
          const response = await fetch(this.urls[next.id]);
          if (!response.ok) throw new Error(`${response.status}`);
          this.blobs.set(next.id, await response.blob());
          this.onProgress();
        } catch {
          // Try the others first; give up only when nothing gets through.
          if (++this.failures > 6) { this.queue = []; this.onFailure(); return; }
          this.queue.push(next);
          await new Promise(resolve => setTimeout(resolve, 400 * this.failures));
        }
      }
    } finally { this.active--; }
  }

  decode(specimen: Specimen, scale: number, width: number, height: number): Promise<ImageBitmap> {
    const options: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
    if (scale < 1) {
      options.resizeWidth = Math.round(width * scale);
      options.resizeHeight = Math.round(height * scale);
      options.resizeQuality = 'high';
    }
    return createImageBitmap(this.blobs.get(specimen.id)!, options);
  }
}
