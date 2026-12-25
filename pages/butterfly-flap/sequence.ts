export type Specimen = {
  id: string;
  name: string;
  sex: string;
  record: string;
  /** Degrees from the body axis that separate the left and right antenna from the wing. */
  antennae: number[];
  /** End of the abdomen, in wing-span units. */
  tail: number;
  hue: number;
  chroma: number;
  light: number;
};

export type Order = 'mix' | 'hue';

const genus = (specimen: Specimen) => specimen.name.split(' ')[0];

function colour({ hue, chroma, light }: Specimen) {
  const angle = hue * Math.PI / 180;
  return [chroma * Math.cos(angle), chroma * Math.sin(angle), light];
}

export function colourDistance(a: Specimen, b: Specimen): number {
  const from = colour(a), to = colour(b);
  return Math.hypot(...from.map((value, index) => value - to[index]));
}

/** Every specimen once, each clearly different from the few before it. */
export function mixOrder(specimens: readonly Specimen[]): Specimen[] {
  const left = [...specimens];
  const result: Specimen[] = left.splice(0, 1);
  while (left.length) {
    const recent = result.slice(-3);
    const remaining = new Map<string, number>();
    for (const specimen of left) remaining.set(genus(specimen), (remaining.get(genus(specimen)) ?? 0) + 1);
    let best = 0, bestScore = -Infinity;
    left.forEach((specimen, index) => {
      const contrast = Math.min(...recent.map((other, age) => colourDistance(specimen, other) + (recent.length - 1 - age) * 14));
      const repeats = recent.filter(other => genus(other) === genus(specimen)).length;
      // Large genera are spread over the whole loop instead of piling up at the end.
      const score = Math.min(contrast, 45) - repeats * 40 + remaining.get(genus(specimen))! / left.length * 60;
      if (score > bestScore) { bestScore = score; best = index; }
    });
    result.push(...left.splice(best, 1));
  }
  return result;
}

/** Around the colour wheel; greys and browns too dull to have a hue close the loop. */
export function hueOrder(specimens: readonly Specimen[]): Specimen[] {
  const dull = (specimen: Specimen) => specimen.chroma < 9;
  return [
    ...specimens.filter(specimen => !dull(specimen)).sort((a, b) => a.hue - b.hue),
    ...specimens.filter(dull).sort((a, b) => b.light - a.light),
  ];
}
