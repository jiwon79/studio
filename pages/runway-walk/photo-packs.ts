export type PhotoPack = {
  url: string;
  length: number;
  mime?: 'image/webp' | 'image/avif';
  entries: { index: number; offset: number; length: number }[];
};

export type PhotoPackLibraries = { webp: PhotoPack[]; avif: PhotoPack[]; original: PhotoPack[] };

/** Slices share the downloaded buffer; no raster decoding or image conversion. */
export function unpackPhotographs(pack: PhotoPack, blob: Blob) {
  if (blob.size !== pack.length) throw new Error('Incomplete photograph pack');
  let end = 0;
  const seen = new Set<number>();
  const photos = new Map<number, Blob>();
  for (const entry of pack.entries) {
    if (!Number.isSafeInteger(entry.length) || entry.length <= 0 || entry.offset !== end || seen.has(entry.index)) {
      throw new Error('Invalid photograph pack index');
    }
    end += entry.length;
    if (end > blob.size) throw new Error('Photograph pack overflow');
    seen.add(entry.index);
    photos.set(entry.index, blob.slice(entry.offset, end, pack.mime ?? 'image/webp'));
  }
  if (end !== blob.size) throw new Error('Unindexed photograph pack data');
  return photos;
}

/** Opening view first, then outwards turn by turn. Neighbouring directions
 * share many photographs, so a view needs few packs beyond those already here. */
export function packOrder(library: readonly number[], directions: Record<string, readonly (number | readonly number[])[]>) {
  const available = new Set(library), order = new Set<number>();
  const yaws = Object.keys(directions).map(Number).sort((a, b) => Math.abs(a) - Math.abs(b) || b - a);
  for (const yaw of yaws) {
    const photos = directions[String(yaw)].flatMap(cut => typeof cut === 'number' ? [cut, cut + 1, cut + 2] : cut);
    for (const index of photos.filter(index => available.has(index)).sort((a, b) => a - b)) order.add(index);
  }
  for (const index of library) order.add(index);
  return [...order];
}
