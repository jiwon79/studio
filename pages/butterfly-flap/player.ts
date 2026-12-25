import type { Texture } from 'three';
import type { Library } from './library';
import type { Renderer, Sheet } from './renderer';
import type { Specimen } from './sequence';

const AHEAD = 6;

/** Changes the specimen on a steady clock, keeping the next few on the GPU. */
export class Player {
  scale = 1;
  /** Specimens at the start of the order that have been downloaded. */
  available = 0;
  current?: Specimen;
  private order: readonly Specimen[] = [];
  private index = 0;
  private elapsed = 0;
  private textures = new Map<string, Texture>();
  private decoding = new Set<string>();
  private width: number;
  private height: number;

  constructor(private library: Library, private renderer: Renderer, sheet: Sheet, private onChange: (specimen: Specimen) => void) {
    this.width = Math.round((sheet.xRange[1] - sheet.xRange[0]) * sheet.halfSpan);
    this.height = Math.round((sheet.yRange[1] - sheet.yRange[0]) * sheet.halfSpan) * 2;
  }

  async start(order: readonly Specimen[], available: number) {
    this.order = order;
    this.available = available;
    await Promise.all(this.upcoming().map(specimen => this.prepare(specimen)));
    this.show(order[0]);
  }

  /** Continue from the current specimen's place in the new order. */
  reorder(order: readonly Specimen[], available: number) {
    this.order = order;
    this.available = available;
    this.index = Math.max(0, order.findIndex(specimen => specimen.id === this.current?.id));
    if (this.index >= available) this.index = 0;
  }

  step(seconds: number, hold: number) {
    this.elapsed += seconds;
    if (this.elapsed >= hold) {
      const next = this.at(1);
      if (next && this.textures.has(next.id)) {
        this.elapsed = Math.min(this.elapsed - hold, hold);
        this.index = this.order.indexOf(next);
        this.show(next);
      } else this.elapsed = hold; // A late photograph holds the present one; the wings keep beating.
    }
    for (const specimen of this.upcoming()) void this.prepare(specimen);
  }

  private at(offset: number): Specimen | undefined {
    return this.available ? this.order[(this.index + offset) % this.available] : undefined;
  }

  private upcoming() {
    return Array.from({ length: AHEAD + 1 }, (_, offset) => this.at(offset)).filter(specimen => specimen !== undefined);
  }

  private show(specimen: Specimen) {
    this.current = specimen;
    this.renderer.show(specimen, this.textures.get(specimen.id)!);
    this.onChange(specimen);
    const keep = new Set([specimen, ...this.upcoming()].map(({ id }) => id));
    for (const [id, texture] of this.textures) {
      if (keep.has(id)) continue;
      texture.dispose();
      this.textures.delete(id);
    }
  }

  /** A damaged photograph leaves the loop instead of stopping it. */
  private drop(specimen: Specimen) {
    const position = this.order.indexOf(specimen);
    if (position < 0) return;
    this.order = this.order.filter(other => other !== specimen);
    if (position < this.available) this.available--;
    if (position < this.index) this.index--;
  }

  private async prepare(specimen: Specimen) {
    const { id } = specimen;
    if (this.textures.has(id) || this.decoding.has(id)) return;
    this.decoding.add(id);
    try {
      const bitmap = await this.library.decode(specimen, this.scale, this.width, this.height);
      this.textures.set(id, this.renderer.texture(bitmap));
      bitmap.close();
    } catch (error) {
      console.error(`Specimen ${id} could not be decoded`, error);
      this.drop(specimen);
    } finally { this.decoding.delete(id); }
  }
}
